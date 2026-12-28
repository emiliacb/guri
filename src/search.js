/** What a person finds with some words and operators: what each plugin that finds something has, and the messages. */
import { partOf } from "./jobs.js";
import { dayOf, parseQuery } from "./operators.js";
import { bare as bareName } from "./places.js";
import { previewOf } from "./quoting.js";
import { placeName } from "./rows.js";
import { viewOf } from "./view.js";
const MOST = 20; // of each kind
const AROUND = 60; // characters at each side of what was found

/** So that case and accents of Latin letters do not matter in a search. It has as many characters as the text. */
const bare = (text) => text.replace(/[À-ɏ]/g, (letter) => letter.normalize("NFD")[0]).toLowerCase();

/** The words of a search. */
export const wordsIn = (q) => bare(String(q ?? "")).split(/\s+/).filter(Boolean);
export const hasAll = (words, text) => ((all) => words.every((word) => all.includes(word)))(bare(text));

/** What a text says around some words, or its start if it has none. */
export function excerptOf(words, text) {
  const has = bare(text);
  const at = Math.max(0, has.indexOf(words.join(" ")), has.indexOf(words.find((word) => has.includes(word))));
  const from = Math.max(0, at - AROUND);
  const around = text.slice(from, at + AROUND * 2).replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g, ""); // half of an emoji is drawn as �
  return from ? `…${around.replace(/^\S*\s/, "")}` : around;
}

const HAS = {
  link: ({ text }) => /https?:\/\/\S/i.test(text),
  image: ({ text }) => /\[image [^\]]*\]/.test(text),
  file: ({ attaches }) => Boolean(attaches),
};

/** A name of a person or of a place as it is compared, with or without its sign. */
export const plain = (name) => bareName(name.replace(/^[@#]/, "").replace(/\/$/, ""));
const isOpen = (state) => !["done", "archived"].includes(state);

/** The user name of who is asked for, also by their full name if nobody else has it. */
function userOf(guri, asked) {
  const name = plain(asked);
  const all = guri.agents();
  const [one, ...others] = all.filter(({ fullname }) => fullname && plain(fullname) === name);
  return !one || others.length || all.some((agent) => agent.name === name) ? name : one.name;
}

/** Whether a message is what the operators ask for, but not where it is. */
function testOf(guri, pieces, zone) {
  const { from, has, since = 0, until = Infinity } = askedBy(guri, pieces, zone);
  return ({ author, at, content }) => from.every((name) => plain(author) === name) && has.every((what) => HAS[what](content)) && at >= since && at < until;
}

/** What the operators ask of what was written, but not where it is: by whom, with what, and between which instants. */
function askedBy(guri, pieces, zone) {
  const asked = { from: [], has: [] }; // `since` and `until` only if a day is asked for: a plugin gets it as JSON
  for (const { name, value } of pieces) {
    if (name === "from") asked.from.push(userOf(guri, value));
    if (name === "has") asked.has.push(value.toLowerCase());
    if (name === "after" || name === "on") asked.since = Math.max(asked.since ?? 0, dayOf(value, zone, name === "after" ? 1 : 0));
    if (name === "before" || name === "on") asked.until = Math.min(asked.until ?? Infinity, dayOf(value, zone, name === "on" ? 1 : 0));
  }
  return asked;
}

/** What a view shows its own way is found by its plugin, or read there. */
const isKept = (view) => view?.kind === "pages" || Boolean(view?.short);

/**
 * The places that a person can read and where `in:` and `is:` leave to look. What a page says is a message too, and its plugin finds it.
 */
async function placesFor(guri, who, pieces) {
  const views = guri.views();
  const states = pieces.some(({ name }) => name === "is") ? new Map((await guri.call("GET /channels", {}, who)).map(({ id, progress }) => [id, progress && (partOf(progress, who.person) ?? "working")])) : undefined;
  return guri.channelsOf(who.person).filter(({ path }) => guri.isIn(who.person, path)).map(({ id, path }) => ({ id, name: placeName(guri, path, who.person) }))
    .filter(({ id, name }) => !isKept(viewOf(views, name)) && pieces.every(({ name: operator, value }) => {
      if (operator === "in") return `${plain(name)}/`.startsWith(`${plain(value)}/`);
      if (operator !== "is") return true;
      const state = states.get(id);
      return state !== undefined && (value.toLowerCase() === "open" ? isOpen(state) : state === value.toLowerCase());
    }));
}

/** The last messages that have the words, which is what a message needs when there are operators. */
function messagesWith(guri, person, places, words, test) {
  const found = guri.search(({ text, child }) => !child && hasAll(words, text), places.map(({ id }) => id), { most: MOST, test: (message) => message.at >= guri.sessions.sinceOf(message.path, person) && test(message) }).reverse();
  return found.map(({ id, channel, author, at, content }) => ({ channel, message: id, title: excerptOf(words, previewOf(content.text).replace(/\s+/g, " ")), where: author, at }));
}

/** What one plugin finds, which fails alone. */
async function foundBy({ path, finds, run }, q, who, asked) {
  try {
    return { title: finds, items: (await run({ q, ...asked }, who)).slice(0, q ? MOST : Infinity) }; // without words it is the list of all of them
  } catch (error) {
    console.error(`${path}: ${error.message}`);
    return { title: finds, items: [] };
  }
}

/**
 * @param {import("./guri.js").Guri} guri
 * @param {string} q words, and operators of operators.js
 * @param {import("./guri.js").Who} who
 * @param {string} [zone] the one of the person, like Europe/Madrid, for the days of the operators
 * @returns {Promise<{ title: string, items: { channel: number, message?: number, title: string, text?: string, where?: string, at?: number }[] }[]>} by kind, without the ones that have nothing
 */
export async function search(guri, q, who, zone) {
  const { pieces, words: written, unknown } = parseQuery(q);
  const words = wordsIn(written);
  if (unknown || !words.length && !pieces.length) return [];
  const finders = [...guri.paths.values()].filter(({ finds, by }) => finds && guri.can(who, by));
  const kept = pieces.find(({ name, value }) => name === "in" && guri.views().some((view) => view.in === plain(value)));
  if (kept) { // only what the plugin of that view finds: it has no other place, and no state of a chat
    const { path } = guri.views().find((view) => view.in === plain(kept.value));
    const finder = finders.find((one) => one.path === `${path}/search`);
    const others = pieces.filter((one) => one !== kept);
    if (!finder || others.some(({ name }) => name === "in" || name === "is")) return [];
    return [await foundBy(finder, written, who, others.length ? askedBy(guri, others, zone) : {})].filter(({ items }) => items.length);
  }
  const found = pieces.length ? [] : await Promise.all(finders.map((one) => foundBy(one, written, who)));
  const places = await placesFor(guri, who, pieces);
  const chats = !words.length && pieces.every(({ name }) => name === "is" || name === "in") && pieces.some(({ name }) => name === "is");
  const last = chats ? { title: "Chats", items: places.map(({ id, name }) => ({ channel: id, title: name })).slice(0, MOST) } : { title: "Messages", items: messagesWith(guri, who.person, places, words, testOf(guri, pieces, zone)) };
  return [...found, last].filter(({ items }) => items.length);
}
