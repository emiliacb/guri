/**
 * How the work of the agents is seen: a line in the conversation, one in their row and a mark in the one of the channel. It only
 * says what the gateway says today: the first agent that works in each channel, with the tool that it uses. The steps of a turn, several
 * agents in one channel, when a turn really started and whether it failed go here too when the gateway sends them.
 */
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { withHint } from "./tooltip.js";

const SOON_MS = 2_000; // what an agent needs to read a message when it does nothing else
const PAUSE_MS = 500; // after a turn ends, so a second click on Stop is not for what comes next

const doing = ({ type, tool }) => tool ? `Using ${tool}` : type === "command" ? "Working" : "Thinking";
const lasted = (ms) => {
  const seconds = Math.floor(ms / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

export const workMark = () => Object.assign(element("span", "pulse"), { role: "img", ariaLabel: "An agent works here" });

/** What the page knows of the work in every channel, also in the ones that are not on the screen. */
export function createWork(app, redraw) {
  const { state } = app;
  const started = new Map(); // by channel, the agent and when this page saw it start
  const waiting = new Map(); // by message, when this page saw that nobody read it, or 0 if somebody else has to end first
  const region = Object.assign(element("div", "unseen-text"), { role: "status" });
  let ended = 0;

  document.body.append(region);

  /** What happened when an agent stops working in a channel. Only the messages of the one on the screen are known. */
  function outcome(bot, { id, name }) {
    const last = id === state.channel ? app.messages(id).findLast(({ author }) => author === bot) : undefined;
    if (last?.content.system) return last.content.text;
    return `${bot} ${last ? "answered" : "finished"} in ${name}`;
  }

  /** Where an agent works. */
  function of(bot, but) {
    const place = app.places().find(({ id }) => id !== but && app.work(id)?.bot === bot);
    return place && { place, text: place.name === `@${bot}` ? "Working" : `Working in ${place.name.replace(`@${bot}/`, "")}` };
  }

  /** Who has to read a message and works in another channel, if that is known. */
  function busyWith({ channel, content: { text } }) {
    const name = app.placeName(channel);
    const bots = name.startsWith("@") ? [name.slice(1).split("/")[0]] : [...(text ?? "").matchAll(/@([^\s@#,.:;!?]+)/g)].map(([, bot]) => bot);
    const bot = bots.find((one) => of(one, channel));
    return bot && `${bot} is in ${of(bot, channel).place.name}`;
  }

  /** A message is not read at once, and it would go up and down the page if each one was seen as waiting. */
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
    of,
    busyWith,
    /** The messages of the channel on the screen that wait for something else to end. */
    queued: (channel) => app.messages(channel).filter(({ id }) => waiting.has(id) && Date.now() - waiting.get(id) > SOON_MS),
    /** Has to be called after each change. */
    follow() {
      followWaiting();
      for (const place of app.places()) {
        const work = app.work(place.id);
        const before = started.get(place.id);
        if (before && before.bot !== work?.bot) {
          started.delete(place.id);
          ended = Date.now();
          region.textContent = outcome(before.bot, place);
        }
        if (work && !started.has(place.id)) started.set(place.id, { bot: work.bot, at: Date.now() });
      }
    },
    justEnded: () => Date.now() - ended < PAUSE_MS,
    lasts: (channel) => Date.now() - (started.get(channel)?.at ?? Date.now()),
  };
}

/** What goes in the message of an agent that did not answer yet: one line, which changes in its place. */
export function workNode(stop) {
  const text = element("span", "doing");
  const time = element("span", "lasted");
  const end = button("stop", "button small-button", icon("stop", { size: 13 }), "Stop");
  const node = element("div", "work", workMark(), text, time, withHint(end, "Stop what it is doing", "Esc"));

  end.addEventListener("click", stop);
  return {
    node,
    update(work, ms) {
      const [now, long] = [doing(work), `· ${lasted(ms)}`];
      if (text.textContent !== now) text.textContent = now;
      if (time.textContent !== long) time.textContent = long;
    },
  };
}
