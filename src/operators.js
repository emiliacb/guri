/** The operators of a search, like from:@guri. The gateway and the screens read them in the same way, and the browser loads this file too. */

/** What each one is for, in the order that they are offered. Messages only have images attached, so there is no has:file. */
export const OPERATORS = { from: "who wrote it", in: "where it is", before: "written before a day", after: "written after a day", on: "written on a day", has: "with a link or an image", is: "the state of a chat" };
/** The values of the ones that have a few. `open` is every state of a chat that did not end. */
export const VALUES = { has: ["link", "image"], is: ["open", "needs", "working", "stopped", "todo", "waiting", "done", "archived"], before: ["today", "yesterday"], after: ["today", "yesterday"], on: ["today", "yesterday"] };

const DAY_MS = 86_400_000;
/** Words, also one with a part in quotes, like in:#terminal/'new trip'. */
const TOKENS = /(?:[^\s'"]+|'[^']*'?|"[^"]*"?)+/g;
/** Some keyboards put an @ before what follows it, so @from: is the same as from:. */
const OPERATOR = new RegExp(`^@?(${Object.keys(OPERATORS).join("|")}):(.*)$`, "i");

/**
 * When a day starts, or nothing if it is not one. `zone` is what getTimezoneOffset() gives where the person is.
 * @param {string} value like 2026-03-09, today or yesterday
 */
export function dayOf(value, zone = new Date().getTimezoneOffset(), now = Date.now()) {
  const word = value.toLowerCase();
  const today = Math.floor((now - zone * 60_000) / DAY_MS) * DAY_MS;
  const at = word === "today" ? today : word === "yesterday" ? today - DAY_MS : /^\d{4}-\d\d-\d\d$/.test(word) ? Date.parse(word) : NaN;
  return Number.isNaN(at) ? undefined : at + zone * 60_000;
}

/** The operator that a word is, also while its value is not written. */
export function operatorOf(word) {
  const [, name, rest] = OPERATOR.exec(word) ?? [];
  return name && { name: name.toLowerCase(), value: rest.replace(/['"]/g, "") };
}

/** Whether a value is one that the operator takes. A person or a place is only known where it is looked for. */
export const isValue = ({ name, value }) => Boolean(value) && (["before", "after", "on"].includes(name) ? dayOf(value) !== undefined : VALUES[name]?.includes(value.toLowerCase()) ?? true);

export const textOf = ({ name, value }) => `${name}:${/\s/.test(value) ? `'${value}'` : value}`;

/**
 * @param {string} q
 * @returns {{ pieces: { name: string, value: string }[], words: string }} `words` is the rest of what was written
 */
export function parseQuery(q) {
  const pieces = [];
  const words = [];
  for (const [word] of String(q ?? "").matchAll(TOKENS)) {
    const one = operatorOf(word);
    if (!one) words.push(word.replace(/^["']|["']$/g, ""));
    else if (isValue(one)) pieces.push(one);
  }
  return { pieces, words: words.join(" ") };
}
