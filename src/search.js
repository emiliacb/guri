/** What a person finds with some words: what each plugin that finds something has, and the messages. */
import { plainText } from "./markdown.js";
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

/** The last messages that have the words. What a page says is a message too, and its plugin finds it. */
function messagesWith(guri, person, words) {
  const views = guri.views();
  const channels = guri.channelsOf(person).filter(({ path }) => guri.isIn(person, path) && viewOf(views, placeName(guri, path, person))?.kind !== "pages").map(({ id }) => id);
  const rows = guri.db.query(`
    SELECT id, channel, author, content ->> '$.text' AS text FROM messages
    WHERE channel IN (SELECT value FROM json_each(?)) AND content ->> '$.text' <> '' AND content ->> '$.child' IS NULL ORDER BY id DESC`).iterate(JSON.stringify(channels));
  return rows.filter(({ text }) => hasAll(words, text)).take(MOST).map(({ id, channel, author, text }) => ({ channel, message: id, title: excerptOf(words, plainText(text).replace(/\s+/g, " ")), where: author })).toArray();
}

/**
 * @param {import("./guri.js").Guri} guri
 * @param {import("./guri.js").Who} who
 * @returns {Promise<{ title: string, items: { channel: number, message?: number, title: string, text?: string, where?: string }[] }[]>} by kind, without the ones that have nothing
 */
export async function search(guri, q, who) {
  const words = wordsIn(q);
  if (!words.length) return [];
  const finders = [...guri.paths.values()].filter(({ finds }) => finds);
  const found = await Promise.all(finders.map(async ({ path, finds, run }) => {
    try {
      return { title: finds, items: (await run({ q }, who)).slice(0, MOST) };
    } catch (error) {
      console.error(`${path}: ${error.message}`);
      return { title: finds, items: [] };
    }
  }));
  return [...found, { title: "Messages", items: messagesWith(guri, who.person, words) }].filter(({ items }) => items.length);
}
