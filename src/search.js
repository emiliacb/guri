/** What a person finds with some words and operators: what each plugin that finds something has, and the messages. */
import { plainText } from "./markdown.js";
import { dayOf, parseQuery } from "./operators.js";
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
  return from ? `…${text.slice(from, at + AROUND * 2).replace(/^\S*\s/, "")}` : text.slice(0, at + AROUND * 2);
}

const DAY_MS = 86_400_000;
const LINK = /https?:\/\/\S/i;
const IMAGE = /\[image [^\]]*\]/;

/** A name of a person or of a place as it is compared, with or without its sign. */
const plain = (name) => bare(name.replace(/^[@#]/, "").replace(/\/$/, ""));
const isOpen = (state) => !["done", "archived"].includes(state);

/** Whether a message is what the operators ask for, but not where it is. */
function testOf(pieces, zone) {
  const tests = pieces.map(({ name, value }) => {
    if (name === "from") return ({ author }) => plain(author) === plain(value);
    if (name === "has") return ({ content }) => (value.toLowerCase() === "link" ? LINK : IMAGE).test(content.text);
    const start = ["before", "after", "on"].includes(name) ? dayOf(value, zone) : undefined;
    if (name === "before") return ({ at }) => at < start;
    if (name === "after") return ({ at }) => at >= start + DAY_MS;
    if (name === "on") return ({ at }) => at >= start && at < start + DAY_MS;
    return () => true;
  });
  return (message) => tests.every((test) => test(message));
}

/**
 * The places that a person can read and where `in:` and `is:` leave to look. What a page says is a message too, and its plugin finds it.
 */
async function placesFor(guri, who, pieces) {
  const views = guri.views();
  const states = pieces.some(({ name }) => name === "is") ? new Map((await who.call("GET /channels")).map(({ id, progress }) => [id, progress?.state ?? (progress ? "working" : undefined)])) : undefined;
  return guri.channelsOf(who.person).filter(({ path }) => guri.isIn(who.person, path)).map(({ id, path }) => ({ id, name: placeName(guri, path, who.person) }))
    .filter(({ id, name }) => viewOf(views, name)?.kind !== "pages" && pieces.every(({ name: operator, value }) => {
      if (operator === "in") return `${plain(name)}/`.startsWith(`${plain(value)}/`);
      if (operator !== "is") return true;
      const state = states.get(id);
      return state !== undefined && (value.toLowerCase() === "open" ? isOpen(state) : state === value.toLowerCase());
    }));
}

/** The last messages that have the words, which is what a message needs when there are operators. */
function messagesWith(guri, places, words, test) {
  const names = new Map(places.map(({ id, name }) => [id, name]));
  const found = guri.search(({ text, child }) => !child && hasAll(words, text), [...names.keys()], { most: MOST, test }).reverse();
  return found.map(({ id, channel, author, at, content }) => ({ channel, message: id, title: excerptOf(words, plainText(content.text).replace(/\s+/g, " ")), where: author, place: names.get(channel), at }));
}

/** What one plugin finds, which fails alone. */
async function foundBy({ path, finds, run }, q, who) {
  try {
    return { title: finds, items: (await run({ q }, who)).slice(0, MOST) };
  } catch (error) {
    console.error(`${path}: ${error.message}`);
    return { title: finds, items: [] };
  }
}

/**
 * @param {import("./guri.js").Guri} guri
 * @param {string} q words, and operators of operators.js
 * @param {import("./guri.js").Who} who
 * @param {number} [zone] what getTimezoneOffset() gives where the person is, for the days of the operators
 * @returns {Promise<{ title: string, items: { channel: number, message?: number, title: string, text?: string, where?: string, place?: string, at?: number }[] }[]>} by kind, without the ones that have nothing
 */
export async function search(guri, q, who, zone) {
  const { pieces, words: written } = parseQuery(q);
  const words = wordsIn(written);
  if (!words.length && !pieces.length) return [];
  const finders = [...guri.paths.values()].filter(({ finds }) => finds);
  const kept = pieces.find(({ name, value }) => name === "in" && guri.views().some((view) => view.in === plain(value)));
  if (kept) { // only what the plugin of that view finds: it knows no other operator
    const { path } = guri.views().find((view) => view.in === plain(kept.value));
    const finder = finders.find((one) => one.path === `${path}/search`);
    return pieces.length > 1 || !finder ? [] : [await foundBy(finder, written, who)].filter(({ items }) => items.length);
  }
  const found = pieces.length ? [] : await Promise.all(finders.map((one) => foundBy(one, written, who)));
  const places = await placesFor(guri, who, pieces);
  const chats = !words.length && pieces.every(({ name }) => name === "is" || name === "in") && pieces.some(({ name }) => name === "is");
  const last = chats ? { title: "Chats", items: places.map(({ id, name }) => ({ channel: id, title: name })).slice(0, MOST) } : { title: "Messages", items: messagesWith(guri, places, words, testOf(pieces, zone)) };
  return [...found, last].filter(({ items }) => items.length);
}
