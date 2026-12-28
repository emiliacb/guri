/** The operators of a search, like from:@guri. The gateway and the screens read them in the same way, and the browser loads this file too. */
import { quoted } from "./places.js";

/** What each one is for, in the order that they are offered. Messages only have images attached, so there is no has:file. */
export const OPERATORS = { from: "who wrote it", in: "where it is", before: "written before a day", after: "written after a day", on: "written on a day", has: "with a link or an image", is: "the state of a chat" };
/** The values of the ones that have a few. `open` is every state of a chat that did not end. */
export const VALUES = { has: ["link", "image"], is: ["open", "needs", "working", "stopped", "todo", "waiting", "done", "archived"], before: ["today", "yesterday"], after: ["today", "yesterday"], on: ["today", "yesterday"] };

const DAY_MS = 86_400_000;
/** Words, also one with a part in quotes, like in:#terminal/'new trip'. */
const TOKENS = /(?:[^\s'"]+|'[^']*'?|"[^"]*"?)+/g;
/** Some keyboards put an @ before what follows it, so @from: is the same as from:. */
const OPERATOR = new RegExp(`^@?(${Object.keys(OPERATORS).join("|")}):(.*)$`, "i");

/** What the clocks of a zone say at an instant, as if it was of UTC. Without a zone, or with one that is not there, the one of this computer. */
function clockIn(zone) {
  const how = { hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" };
  let format;
  try {
    format = new Intl.DateTimeFormat("en-US", { ...how, timeZone: zone });
  } catch {
    format = new Intl.DateTimeFormat("en-US", how);
  }
  return (at) => {
    const { year, month, day, hour, minute, second } = Object.fromEntries(format.formatToParts(at).map(({ type, value }) => [type, Number(value)]));
    return Date.UTC(year, month - 1, day, hour, minute, second);
  };
}

/**
 * When a day starts where the person is, or nothing if it is not one. A change of the clock makes some days shorter or longer than others.
 * @param {string} value like 2026-03-09, today or yesterday
 * @param {string} [zone] the one of the person, like Europe/Madrid
 * @param {number} [later] how many days after that one
 */
export function dayOf(value, zone, later = 0, now = Date.now()) {
  const word = value.toLowerCase();
  const clock = clockIn(zone);
  const today = Math.floor(clock(now) / DAY_MS) * DAY_MS;
  const named = word === "today" ? today : word === "yesterday" ? today - DAY_MS : /^\d{4}-\d\d-\d\d$/.test(word) ? Date.parse(word) : NaN;
  if (Number.isNaN(named)) return undefined;
  const midnight = named + later * DAY_MS; // as if it was of UTC
  // The offset of the zone at that instant, and not the one of today. Where the clock skips midnight, the day starts after it.
  const found = [-DAY_MS, DAY_MS].map((near) => midnight - (clock(midnight + near) - (midnight + near))).filter((at) => clock(at) >= midnight);
  return Math.min(...found);
}

/** The operator that a word is, also while its value is not written. */
export function operatorOf(word) {
  const [, name, rest] = OPERATOR.exec(word) ?? [];
  return name && { name: name.toLowerCase(), value: rest.replace(/'([^']*)'?|"([^"]*)"?/g, "$1$2") };
}

/** Whether a value is one that the operator takes. A person or a place is only known where it is looked for. */
const isValue = ({ name, value }) => Boolean(value) && (["before", "after", "on"].includes(name) ? dayOf(value) !== undefined : VALUES[name]?.includes(value.toLowerCase()) ?? true);

export const textOf = ({ name, value }) => `${name}:${quoted(value, /[\s'"]/)}`;

const fold = (text) => text.replace(/[À-ɏ]/g, (letter) => letter.normalize("NFD")[0]).toLowerCase();

/** A text in parts, each one with whether it is one of the words that were looked for. @returns {[string, boolean][]} */
export function marked(text, words = []) {
  const has = fold(text);
  const is = new Array(text.length).fill(false);
  for (const word of words.map(fold)) for (let at = has.indexOf(word); word && at >= 0; at = has.indexOf(word, at + word.length)) is.fill(true, at, at + word.length);
  const parts = [];
  for (let at = 0, end = 1; end <= text.length; end++) if (end === text.length || is[end] !== is[at]) [at] = [end, parts.push([text.slice(at, end), is[at]])];
  return parts;
}

/** The word that is being written at the end, or "". */
export const lastWord = (text) => /\s$/.test(text) ? "" : String(text).match(TOKENS)?.at(-1) ?? "";

/** Takes out of a text the operators that are complete, which are the ones with something after them. */
export function takeOperators(text) {
  const pieces = [];
  const rest = text.replace(/((?:[^\s'"]+|'[^']*'|"[^"]*")+)\s+/g, (all, word) => {
    const one = operatorOf(word);
    if (!one || !isValue(one)) return all;
    pieces.push(one);
    return "";
  });
  return { pieces, rest };
}

/**
 * @param {string} q
 * @returns {{ pieces: { name: string, value: string }[], words: string, operators: boolean, unknown: boolean }} `words` is the rest of what was written,
 * and `unknown` says that an operator has a value that it does not take, so nothing fits
 */
export function parseQuery(q) {
  const pieces = [];
  const words = [];
  let [operators, unknown] = [false, false];
  for (const [word] of String(q ?? "").matchAll(TOKENS)) {
    const one = operatorOf(word);
    if (!one) words.push(word.replace(/^["']|["']$/g, ""));
    else if (isValue(one)) pieces.push(one);
    else if (one.value) unknown = true;
    operators ||= Boolean(one);
  }
  return { pieces, words: words.join(" "), operators, unknown };
}
