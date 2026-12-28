/**
 * The log of a message, a channel or an agent, in words: who changed what and when, and what it had before. The browser loads this file too.
 */
import { when } from "./thread.js";

/** What is not changed but done, by what it had before. */
const DOES = {
  archived: (was) => was ? "opened it again" : "archived it",
  skipped: () => "archived it by skipping it",
  access: (was) => was ? "took its access away" : "gave it access",
  password: () => "gave it a new password",
  verified: () => "verified it",
  picture: (was) => was ? "changed the picture" : "chose a picture",
  stopped: (was) => was ? "started it again" : "stopped it",
};

const isEmpty = (was) => was === null || was === undefined || was === "";
const NAMES = { fullname: "full name" };
const wordsOf = ([field, was]) => DOES[field]?.(was) ?? `${isEmpty(was) ? "set" : "changed"} the ${NAMES[field] ?? field}`;

/** What a text has that another one does not, without the lines that both have before and after it. */
function partOf(text, other) {
  const [lines, others] = [text, other].map((one) => one.split("\n"));
  const most = Math.min(lines.length, others.length);
  let from = 0;
  let same = 0;
  while (from < most && lines[from] === others[from]) from++;
  while (same < most - from && lines.at(-1 - same) === others.at(-1 - same)) same++;
  const part = lines.slice(from, lines.length - same).join("\n").trim();
  return part ? [...(from ? ["…"] : []), part, ...(same ? ["…"] : [])].join("\n\n") : "Nothing";
}

/**
 * One line for each change, the last one first.
 * @param {{ at: number, by: string, was: Record<string, any> }[]} log as the gateway gives it, oldest first
 * @param {string} [text] what a message says now
 * @param {(text: string) => string} [read] what is seen of a text
 * @param {boolean} [isWhole] whether the texts are given in `texts` as they are seen, to compare them, and not in `versions`
 * @param {(name: string, at: number) => string} [called] the name that is shown of who changed it
 * @returns {{ id: number, title: string, before?: string, versions: { title: string, text: string }[], texts?: { before: string, after: string } }[]} `versions` is what to show when it is opened: what each field had, and of a text only what changed, before and after. `before` is all what it said. Without any, the title says it all
 */
export const changesOf = (log, text, read = (one) => one, isWhole = false, called = (name) => name) => log.map(({ at, by, was }, id) => {
  const after = "text" in was ? log.slice(id + 1).find((one) => "text" in one.was)?.was.text ?? text : undefined;
  const isApart = isWhole && after !== undefined;
  const fields = Object.entries(was).filter(([field]) => !DOES[field] && !(isApart && field === "text"));
  const [seen, seenAfter] = [was.text, after].map((one) => read(one ?? ""));
  return {
    id,
    title: `${called(by, at)} ${Object.entries(was).map(wordsOf).join(" and ")}, ${when(at)}`,
    before: was.text,
    versions: [
      ...fields.map(([field, had]) => ({ title: fields.length > 1 ? `The ${NAMES[field] ?? field} before` : "Before", text: isEmpty(had) ? "It had nothing" : after !== undefined && field === "text" ? partOf(seen, seenAfter) : String(had) })),
      ...(after === undefined || isApart ? [] : [{ title: "After", text: partOf(seenAfter, seen) }]),
    ],
    ...(isApart && { texts: { before: seen, after: seenAfter } }),
  };
}).reverse();

/**
 * Asks for the logs, which come with nothing else.
 * @param {{ app: any, redraw: () => void }} options
 */
export function createChanges({ app, redraw }) {
  const logs = new Map(); // by the path and what goes in it

  /** Where the log of a row is. A private conversation has the one of its agent. */
  const placeOf = ({ id, name }) => /^@[^/]+$/.test(name) ? { path: "GET /agents/:name/log", input: { name: name.slice(1) } } : { path: "GET /channels/:channel/log", input: { channel: id } };
  const keyOf = ({ path, input }) => `${path} ${JSON.stringify(input)}`;

  /** Asks for it again. What there was stays until it comes, which is when the promise ends. */
  function ask(place) {
    const key = keyOf(place);
    return app.call(place.path, place.input).then((log) => logs.set(key, { log, error: "" }), ({ message }) => logs.set(key, { log: [], error: message })).finally(redraw);
  }

  return {
    placeOf,
    ask,
    /** What came last, or nothing yet. */
    of: (place) => logs.get(keyOf(place)),
    /** Whether a row had any change, for its options. */
    has: (row) => logs.get(keyOf(placeOf(row)))?.log.length > 0,
  };
}
