/**
 * What two people say of how their chat is: what is over the field, with a button for each thing that they can say, and the same in its options.
 * What needs words, like why it cannot be, is written in the field of the messages. The browser loads this file too.
 */
import { when } from "./thread.js";
import { byId } from "./view.js";
import { isAgent, shownName } from "./who.js";

const HOUR = 3_600_000;
/** What is asked over the field while the words are written there, and what the field says. */
const WORDS = {
  failed: ["Why can it not be done?", "The reason"],
  asks: ["What do you need to know?", "Your question"],
  waits: ["When do you go on with it?", "Or a time, like 18:00 or 2027-01-31 09:00"],
};

/** The next time that the clock says 9 in the morning of a day that `fits`. */
function morning(now, fits = () => true) {
  const day = new Date(now);
  do day.setDate(day.getDate() + 1); while (!fits(day));
  return day.setHours(9, 0, 0, 0);
}
const timesFrom = (now) => [["In an hour", now + HOUR], ["Tomorrow at 9:00", morning(now)], ["Monday at 9:00", morning(now, (day) => day.getDay() === 1)]];

/** A time as a person writes it, in their clock. Without a day it is the next time that it comes. `now` is the time in the gateway, which refuses one that passed. @returns {number | undefined} */
export function timeIn(text, now) {
  const [, day, hour = "9:00"] = text.trim().match(/^(?:(\d{4}-\d\d-\d\d)(?:[ T]|$))?(\d{1,2}:\d\d)?$/) ?? [];
  if (!text.trim() || (!day && !/\d:/.test(text))) return undefined;
  const today = new Date(now);
  const at = new Date(day ? `${day}T00:00` : today.setHours(0, 0, 0, 0));
  const [hours, minutes] = hour.split(":").map(Number);
  if (Number.isNaN(at.getTime()) || hours > 23 || minutes > 59) return undefined;
  at.setHours(hours, minutes);
  if (!day && at.getTime() <= now) at.setDate(at.getDate() + 1);
  return at.getTime() > now ? at.getTime() : undefined;
}

/**
 * @param {object} options
 * @param {any} options.app
 * @param {{ text: () => string, set: (text: string) => void }} options.field
 * @param {(path: string, input: object) => Promise<any>} options.edit
 * @param {(channel: number) => void} options.go
 * @param {() => void} options.write gives the keys to the field, also from an option of a sidebar
 * @param {() => boolean} options.isAsked whether a question is over the field, which goes first
 * @param {(error: { message: string }) => void} options.warn
 */
export function createTelling({ app, field, edit, go, write, isAsked, warn }) {
  const { state } = app;
  let writing; // the `channel` and what the words that are written now are for

  /** A chat between two people, as who looks has it. */
  function chatOf(channel) {
    const { name, progress } = byId(app.places(), channel) ?? {};
    const me = app.me().name;
    if (!progress || isAgent(app, progress.agent)) return undefined;
    const other = name.slice(1).split("/")[0];
    return { ...progress, other, isAlone: other === me, isMine: progress.agent === me, isOver: ["done", "archived"].includes(progress.state) };
  }

  const tell = (channel, is, more) => edit("POST /channels/:channel/progress", { channel, is, ...more });
  const wait = (channel, at) => {
    writing = undefined;
    return tell(channel, "waits", { until: new Date(at).toISOString().slice(0, 16) });
  };

  /** What can be said now, the first the one that is most likely. */
  function movesOf(channel) {
    const { isMine, isAlone, isOver, state: is } = chatOf(channel) ?? {};
    const says = (title, one) => ({ title, is: one, run: () => { void tell(channel, one); } });
    const writes = (title, one) => ({ title, is: one, run() {
      if (state.channel !== channel) go(channel);
      state.quoting = undefined;
      writing = { channel, is: one };
      write();
    } });
    if (is === undefined) return [];
    if (isOver) return [says("Open again", "reopened")];
    if (!isMine) return [says("Done", "done")];
    return [is !== "working" && says("Start", "started"), says("Done", "done"), !isAlone && writes("I can't", "failed"), !isAlone && is !== "needs" && writes("Ask", "asks"), writes("Not before", "waits")].filter(Boolean);
  }

  function now() {
    const { isMine, isOver } = (writing && writing.channel === state.channel && chatOf(state.channel)) || {};
    return isMine && !isOver ? writing : undefined;
  }

  function lineOf({ agent, by, other: name, isAlone, isMine, state: is, until }) {
    const [doer, other] = [agent, name].map((one) => shownName(app, one));
    const who = isMine ? "You" : doer;
    return {
      todo: isAlone ? "Not started" : isMine ? by === agent ? `You said to ${other} that you do this` : `${other} asked you for this` : `Waiting for ${doer}`,
      working: `${who} started`, waiting: until && `${who} ${isMine ? "go" : "goes"} on at ${when(until)}`,
      needs: `Waiting for the answer of ${other}`, done: "Done", archived: "Archived",
    }[is];
  }

  /** @returns {{ says: string, choices: { title: string, primary?: boolean, run: () => void }[] } | undefined} what goes over the field */
  function shown() {
    const chat = chatOf(state.channel);
    if (!chat || isAsked()) return undefined;
    const { channel, is } = now() ?? {};
    if (!is) return { says: lineOf(chat), choices: movesOf(state.channel).map((one, i) => ({ ...one, primary: !i && chat.isMine && !chat.isOver })) };
    const times = is === "waits" ? timesFrom(app.now()).map(([title, at]) => ({ title, run: () => { void wait(channel, at); } })) : [];
    return { says: WORDS[is][0], choices: [...times, { title: "Cancel", run: leave }] };
  }

  function leave() { writing = undefined; }

  return {
    shown, now, leave,
    pick: (index) => shown()?.choices[index]?.run(),
    /** The same as options of the chat, where the times are inside. */
    options: (channel) => movesOf(channel).map((one) => one.is === "waits" ? { title: one.title, is: one.is, inside: [...timesFrom(app.now()).map(([title, at]) => ({ title, run: () => { void wait(channel, at); } })), { title: "Another time", run: one.run }] } : one),
    /** What the field says while nothing is written. */
    placeholder: () => now() && WORDS[now().is][1],
    /** What was written is what they say. False if it is only a message. */
    submit(text) {
      const { channel, is } = now() ?? {};
      if (!is) return false;
      const at = is === "waits" && timeIn(text, app.now());
      if (is === "waits" && !at) {
        field.set(text);
        warn({ message: "Write a time that has not passed, like 18:00 or 2027-01-31 09:00" });
        return true;
      }
      const before = writing;
      writing = undefined;
      void (at ? wait(channel, at) : tell(channel, is, { text })).then((taken) => {
        if (taken || state.channel !== channel || field.text()) return;
        writing = before;
        field.set(text);
      });
      return true;
    },
  };
}
