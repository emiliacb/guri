/** What a screen knows of the work in every channel, also in the ones that are not on it: since when each one works, and which messages wait. The browser loads this file too. */
import { lasted } from "./jobs.js";
import { machineText, queueText } from "./machines.js";

const SOON_MS = 2_000; // what an agent needs to read a message when it does nothing else

/** What an agent does and for how long, apart because only the second one moves. @returns {[string, string]} */
export function workTexts({ machine, tool, type, queued }, ms) {
  if (queued) return [queueText(queued), ""];
  if (machine) return [machineText(machine), ""];
  return [tool ? `Using ${tool}` : type === "command" ? "Working" : "Thinking", `· ${lasted(ms, 1)}`];
}

/**
 * @param {any} app
 * @param {() => void} redraw
 * @param {(bot: string, place: any) => void} [onEnd] an agent stopped working there
 */
export function createWork(app, redraw, onEnd = () => {}) {
  const { state } = app;
  const started = new Map(); // by channel, the agent and when this screen saw it start
  const waiting = new Map(); // by message, when this screen saw that nobody read it, or 0 if somebody else has to end first

  /** Where an agent works, out of a channel. */
  const of = (bot, but) => app.places().find(({ id }) => id !== but && app.work(id)?.bot === bot);

  /** Who has to read a message and works in another channel, if that is known. */
  function busyWith({ channel, content: { text } }) {
    const name = app.placeName(channel);
    const bots = name.startsWith("@") ? [name.slice(1).split("/")[0]] : [...(text ?? "").matchAll(/@([^\s@#,.:;!?]+)/g)].map(([, bot]) => bot);
    const bot = bots.find((one) => of(one, channel));
    return bot && `${bot} is in ${app.titleOf(of(bot, channel).id)}`;
  }

  /** A message is not read at once, and it would go up and down the screen if each one was seen as waiting. */
  function followWaiting() {
    const messages = state.channel === null ? [] : app.messages(state.channel).filter((message) => message.waiting);
    for (const id of waiting.keys()) if (!messages.some((message) => message.id === id)) waiting.delete(id);
    for (const message of messages) {
      if (waiting.has(message.id)) continue;
      waiting.set(message.id, started.has(message.channel) || busyWith(message) ? 0 : Date.now());
      setTimeout(redraw, SOON_MS + 50);
    }
  }

  return {
    busyWith,
    /** The messages of the channel on the screen that wait for something else to end. */
    queued: (channel) => channel === null ? [] : app.messages(channel).filter(({ id }) => waiting.has(id) && Date.now() - waiting.get(id) > SOON_MS),
    /** Has to be called after each change. */
    follow() {
      followWaiting();
      for (const place of app.places()) {
        const work = app.work(place.id);
        const before = started.get(place.id);
        if (before && before.bot !== work?.bot) {
          started.delete(place.id);
          onEnd(before.bot, place);
        }
        if (work && (!started.has(place.id) || started.get(place.id).queued !== Boolean(work.queued))) started.set(place.id, { bot: work.bot, queued: Boolean(work.queued), at: Date.now() });
      }
    },
    lasts: (channel) => Date.now() - (started.get(channel)?.at ?? Date.now()),
  };
}
