/** What a conversation shows, the same way in every screen. The browser loads this file too. */
import { machineText, queueText } from "./machines.js";

const TOGETHER_MS = 5 * 60_000; // two messages of the same author closer than this are one block

/** When something was: the time, and the day too if it was not today. */
export const when = (at) => new Date(at).toLocaleString("en-GB", { ...(new Date(at).toDateString() === new Date().toDateString() ? {} : { day: "numeric", month: "short" }), hour: "2-digit", minute: "2-digit" });

/** The hour, with the day only if it is another day than the one that the line says by being there. Put together here, because each place writes a date its own way. */
function goesOn(resets, said) {
  const at = new Date(resets);
  const hour = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return resets - said < 86_400_000 ? `at ${hour}` : `from ${at.getDate()} ${at.toLocaleString("en-GB", { month: "short" })} at ${hour}`;
}

/** What a message says of its last change, below its text. */
export const editedBy = ({ called, at }) => `edited by ${called}, ${when(at)}`;

/** What to say of a message in the name of a person that they did not write in a screen at that moment. */
export const writtenBy = ({ person, content: { first, asked, outside } }) => person ? first ? "for later" : asked ? "automatic" : outside ? `through ${outside}` : "" : "";

/** What a channel has, in a line. */
export function channelText({ deadline, goal, description }) {
  const [day, hour = "23:59"] = deadline?.split(" ") ?? [];
  const end = new Date(`${day}T${hour}`);
  const due = day && `${end < new Date() ? "was due" : "due"} ${end.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}${deadline.includes(" ") ? ` ${hour}` : ""}`;
  return [due, goal, description].filter(Boolean).join(" · ");
}

/** What a message says of its thread, below its text. */
export const answersOf = ({ count }) => `${count} answer${count === 1 ? "" : "s"}`;

/** When a task has to be ready, as people say it. */
function untilText(until) {
  const end = new Date(until);
  const days = Math.round((new Date(until).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  const day = ["today", "tomorrow"][days] ?? end.toLocaleDateString("en-GB", days > 1 && days < 7 ? { weekday: "long" } : { day: "numeric", month: "short" });
  const hour = end.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return hour === "23:59" ? day : `${day} ${hour}`;
}

/** What is asked before a plugin is refused. */
export const REFUSES = "Its files are deleted, and the agent that made it is told not to propose it again";

/** What accepting the offer of an agent does. */
const offeredText = ({ to, offered, called }, author) => `${called.offered} suggests ${to === offered || to === author ? "this for" : "asking"} ${called.to}`;

/**
 * The line below the text of a message: the task that it offers, until somebody dismisses it, the plugin that waits for a yes, the way to the settings that solve what it says, or the button of what is attached to it.
 * @returns {{ text: string, acts?: [string, string], channel?: number, settings?: string, file?: string } | undefined} `acts` are what its two buttons say, with the keys a and d, until somebody answers it. Then `channel` is the chat of a task, for who can read it. `settings` is the section that it opens
 */
export function offerOf({ author, content: { offer, nowhere, attached, draft, refused } }) {
  if (nowhere) return { text: "Open Computers", settings: "machines" };
  if (attached) return { text: attached.about, file: attached.does === "open" ? "Open" : "Download" };
  if (draft) return refused ? { text: "Refused" } : { text: "It waits for your yes", acts: ["Look at it", "Refuse"] };
  if (!offer || offer.answer?.accepted === false) return undefined;
  const { goal, until, answer } = offer;
  return { text: [`${offer.offered && !answer ? offeredText(offer, author) : offer.called.to}: ${goal}`, until && untilText(until)].filter(Boolean).join(" · "), acts: answer ? undefined : ["Add", "Dismiss"], channel: answer?.channel };
}

/** What a bot is doing, with a mark that moves. `now` is the time in the gateway. */
export function loadingText(work, now) {
  const ms = Math.max(0, now - (work.since ?? 0));
  return `${"⠖⠲⢲⢰⣰⣠⣄⣆⡆⡖"[Math.floor(ms / 100) % 10]} ${work.queued ? queueText(work.queued, now) : work.machine ? machineText(work.machine, now) : `${work.tool ? `using ${work.tool}` : work.type === "command" ? "working" : "thinking"} ${Math.floor(ms / 1000)}s`} · Esc stops it`;
}

/** Each reply goes after the last message it had read, and not after the ones that arrived while it was made. */
function inOrder(messages) {
  const sorted = [];
  for (const message of messages) {
    const late = message.person || message.read == null ? -1 : sorted.findIndex((other) => other.person && other.id > message.read);
    sorted.splice(late < 0 ? sorted.length : late, 0, message);
  }
  return sorted;
}

/**
 * What a conversation shows, from top to bottom. The `reply` is where the one on its way goes: before the messages that wait.
 * With `again` a message has the same author as the one above, and `cleared` is the line below the last /clear. With `asks` it begins what a
 * person asks, and a screen keeps it at the top: what they write after it, until an agent answers, is the same question.
 * @param {any[]} messages
 * @param {boolean} busy whether there is a reply on its way
 * @returns {{ type: "message" | "reply" | "cleared", message?: any, again?: boolean, asks?: boolean }[]}
 */
export function threadOf(messages, busy) {
  // When an account has its limit again is said with the clock of who reads.
  const sorted = inOrder(messages).map((one) => {
    if (!one.content.resets) return one;
    const goes = `. It can go on ${goesOn(one.content.resets, one.at)}`;
    return { ...one, drawn: one.drawn + goes, content: { ...one.content, text: one.content.text + goes } };
  });
  // What /clear answers. Only the last one gets a line: the bots do not see what is above it.
  const cleared = sorted.findLast(({ content }) => content.system && /starts? fresh\. The messages are still saved/.test(content.text));
  const items = [];
  let previous;
  let replied = false;
  let asker; // whose question has no answer yet

  for (const message of sorted) {
    if (message.waiting && !replied) {
      items.push({ type: "reply" });
      replied = true;
      if (busy) previous = asker = undefined;
    }
    const asks = Boolean(message.person && !message.content.child && message.author !== asker);
    if (asks) asker = message.author;
    else if (!message.person && !message.content.system) asker = undefined; // a quiet line is not an answer
    items.push({ type: "message", message, again: message.person && !writtenBy(message) && message.author === previous, asks });
    previous = writtenBy(message) ? undefined : message.author;
    if (message === cleared) {
      items.push({ type: "cleared" });
      previous = asker = undefined; // the name again, below the line
    }
  }
  return replied ? items : [...items, { type: "reply" }];
}

const dayOf = (at) => new Date(at).toDateString();

/** The name of a day, above its messages. */
export function dayName(at) {
  const day = new Date(at);
  const today = new Date();
  const days = Math.round((today.setHours(0, 0, 0, 0) - new Date(day).setHours(0, 0, 0, 0)) / 86_400_000);
  return ["Today", "Yesterday"][days] ?? day.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", ...(day.getFullYear() !== today.getFullYear() && { year: "numeric" }) });
}

/**
 * What threadOf() says, or withOpened() of it, with the days, for a screen that puts them apart. With `again` a message goes under the name of the one above.
 * @param {any[]} items
 * @param {boolean} busy
 */
export function blocksOf(items, busy) {
  const blocks = [];
  let previous;
  for (const { type, message, line, rows, asks } of items) {
    if (type === "reply" && !busy) continue;
    if (!message) {
      blocks.push({ key: type, type });
      previous = undefined;
      continue;
    }
    if (!previous?.at || dayOf(previous.at) !== dayOf(message.at)) {
      if (previous || dayOf(message.at) !== dayOf(Date.now())) blocks.push({ key: `day ${message.id}`, type: "day", at: message.at });
      previous = undefined;
    }
    const again = previous?.author === message.author && ![previous, message].some((one) => one.content.system || writtenBy(one)) && Math.abs(message.at - previous.at) < TOGETHER_MS;
    blocks.push({ key: message.id, type, message, again, asks, line, rows });
    previous = message;
  }
  return blocks;
}
