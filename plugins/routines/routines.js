/**
 * The routines: messages that are written later, once or every so often. Each one is a message in the channel routines, with its first
 * time in `first`, in UTC, so nobody answers it, how often in `every`, once or a number of m, h, d or w, and `stopped` when it was.
 * What it writes has its id in `routine`, in a channel inside that one: it is how the plugin knows that this time was done.
 */
import { Fatal, mentionsOf } from "guri";

const CHANNEL = "routines";
const UNITS = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
const MIN_MS = 5 * UNITS.m; // each time leaves a channel
const WAIT_MS = UNITS.m; // the longest timer: one does not count while the computer sleeps, and above 24.8 days it ends at once

const lengthOf = (every) => {
  const [, count, unit] = every.match(/^(\d{1,3})([mhdw])$/) ?? [];
  return every === "once" ? Infinity : count * UNITS[unit];
};

/** The last time that a routine had until `now`, if any, and the next one, or Infinity. */
function timesOf({ first, every }, now) {
  const [start, length] = [Date.parse(first), lengthOf(every)];
  if (now < start) return { next: start };
  const last = start + (Math.floor((now - start) / length) * length || 0);
  return { last, next: last + length };
}

const utc = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");

function stateOf(content) {
  const { next } = timesOf(content, Date.now());
  return `${content.every} · ${content.stopped ? "stopped" : next === Infinity ? "done" : `next ${utc(next)} UTC (${new Date(next).toLocaleString("sv").slice(0, 16)} here)`}`;
}

/** A routine as people and bots read it. */
const describe = ({ id, content }) => `routine ${id} · ${stateOf(content)} · ${content.text}`;

/** @param {import("guri").Guri} guri */
function createRoutines(guri) {
  const scheduled = () => guri.find("m.content ->> '$.first' IS NOT NULL AND m.content ->> '$.stopped' IS NULL");
  let timer;
  let next = Infinity; // when the nearest one is

  /** Its times have a message with its id in `routine`, so one that was done stays done after its channel gets another name. */
  function isLate({ id, content }, now) {
    const { last } = timesOf(content, now);
    const busy = [...guri.states.values()].some(({ turn, waiting }) => [...turn, ...waiting].some((row) => row.content.routine === id));
    return last && !busy && !guri.find("m.content ->> '$.routine' = ? AND m.at >= ?", id, last).length;
  }

  function write({ id, path, author, content: { text, first, every, host } }, now) {
    guri.readConfig(); // it may have been edited by hand
    const words = text.normalize("NFD").replace(/@\S+|\p{M}/gu, "").toLowerCase().match(/[a-z0-9]+/g) ?? ["routine"];
    const name = `${path}/${words.slice(0, 4).join("-").slice(0, 40)}-${utc(timesOf({ first, every }, now).last).replace(/[-:]/g, "").replace(" ", "-")}`;
    // Together, so closing in the middle does not leave a channel without its message.
    guri.db.transaction(() => guri.dispatch({ channel: guri.create(guri.exists(name) ? `${name}-${id}` : name, author), author, content: { text, asked: id, routine: id, host } }))();
    guri.pump();
  }

  /** Writes the ones whose time came, each one once however many times it missed, and waits for the nearest. */
  function attend() {
    if (guri.stopped) return;
    const [now, routines] = [Date.now(), scheduled()];
    for (const routine of routines) {
      try {
        if (!isLate(routine, now)) continue;
        write(routine, now);
        guri.onChange(routine); // its next time is another one
      } catch (error) { guri.attention.fail(`the routine ${routine.id} failed: ${error.message}`, { channel: routine.channel, asked: routine.id, routine: routine.id }); } // with its id this time is done
    }
    next = Math.min(...routines.map(({ content }) => timesOf(content, now).next));
    wait();
    guri.onRefresh("GET /routines");
  }

  function wait() {
    clearTimeout(timer);
    if (next < Infinity) timer = setTimeout(() => Date.now() < next ? wait() : attend(), Math.min(next - Date.now(), WAIT_MS));
  }

  const listOf = (person) => scheduled().filter(({ author }) => author === person);

  return {
    attend,
    /** As a text, and as the View of the tab, which also has the channels that the routines opened. */
    list(person) {
      const open = (channel) => ({ title: "open", path: "GET /channels/:channel", input: { channel } });
      const opened = guri.channelRows().filter(({ path }) => path.startsWith(`${CHANNEL}/`) && guri.isIn(person, path)).sort((a, b) => b.id - a.id);
      const left = listOf(person).filter(({ content }) => timesOf(content, Date.now()).next < Infinity);
      const rows = left.map(({ id, channel, content }) => ({
        id, title: content.text, text: stateOf(content),
        actions: [open(channel), { title: "stop", key: "s", path: "DELETE /routines/:id", input: { id }, confirm: "It will not be written again" }],
      }));
      return {
        text: left.map(describe).join("\n") || "You have no routines.",
        rows: [...rows, ...opened.map(({ id, path }) => ({ id: `#${id}`, title: path.slice(CHANNEL.length + 1), status: "opened", actions: [open(id)] }))],
      };
    },

    /** `by` is the bot that they asked for it, if they did. */
    stop(id, person, by = person) {
      const routine = listOf(person).find((one) => one.id === Number(id));
      if (!routine) throw new Fatal(`you have no routine ${id}`, 404);
      guri.amend(routine, by, { stopped: true });
      const [stopped] = guri.find("m.id = ?", routine.id);
      guri.onChange(stopped);
      attend();
      return describe(stopped);
    },

    /** The `bot` does it if the text names nobody. With `tool` it is the one that asks, and it cannot make work one that it could not write to. It runs in the `host` where it was asked for. */
    create({ first, every = "", text = "" }, { person, bot, tool, host }) {
      const now = Date.now();
      const [, day, hour] = first.match(/^(?:(\d{4}-\d\d-\d\d)[T ])?(\d\d:\d\d)Z?$/) ?? [];
      const start = Date.parse(`${day ?? utc(now).slice(0, 10)}T${hour}Z`);
      const at = !day && start <= now ? start + UNITS.d : start;

      if (!(at > now)) throw new Fatal(`write a time that has not passed, in UTC, like 09:00 or 2027-01-31T09:00. Now it is ${utc(now)}`);
      if (!(lengthOf(every) >= MIN_MS)) throw new Fatal("after the time write how often: once, or a number with m, h, d or w, like 1d, from 5m");
      if (!text.trim() || text.startsWith("/")) throw new Fatal("write at the end what to do, and not a command");
      const channel = guri.exists(CHANNEL) ? guri.join(CHANNEL, person) : guri.create(CHANNEL, person);
      const bots = guri.botsIn(CHANNEL);
      const named = mentionsOf(text).filter((name) => bots.includes(name));
      const doers = named.length ? named : [bots.includes(bot) ? bot : bots[0]];
      const stranger = tool && doers.find((name) => name !== bot && !guri.canTalk(bot, name));
      if (stranger) throw new Fatal(`only a person can make a routine for ${stranger}`);
      const content = { text: named.length ? text : `@${doers[0]} ${text}`, first: new Date(at).toISOString(), every, host };
      const routine = guri.dispatch({ channel, author: person, content });
      attend();
      return `${describe(routine)}\nWhoever is in #${CHANNEL} can read it, and its answers.`;
    },
  };
}

/** @type {WeakMap<object, ReturnType<typeof createRoutines>>} the ones of each guri, which have the timer */
const known = new WeakMap();
export const routinesOf = (guri) => known.get(guri) ?? known.set(guri, createRoutines(guri)).get(guri);

export const attend = (_, { guri }) => routinesOf(guri).attend();
export const list = (_, { guri, person }) => ({ kind: "list", ...routinesOf(guri).list(person) });
export const stop = ({ id }, { guri, person }) => ({ text: routinesOf(guri).stop(id, person) });

export function write({ first, every, text, stop: id }, who) {
  const { guri, person, work } = who;
  const routines = routinesOf(guri);
  if (id !== undefined) return routines.stop(id, person, who.tool ? who.bot : person);
  if (!first) return routines.list(person);
  if (work?.rows.some((row) => row.asks && (!row.person || row.content.asked))) throw new Error("only a person can ask for a routine, and not another routine");
  return routines.create({ first, every, text }, who);
}
