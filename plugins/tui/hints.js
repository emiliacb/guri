/** The line below the conversation: in which part the keys are, and what they do there. What it says is in navigation.hints(). */
import { rowOf } from "./hits.js";
import { paint } from "./markdown.js";
import { clean, short } from "./text.js";

const KEYS = 4; // that it says of a part
const GAP = " · ";

/**
 * Only the keys that fit whole are there, and the last one, which shows all of them, always is.
 * @param {{ part: string, info?: string, ways: { text: string, key?: string, run?: () => void }[] }} hints
 * @param {number} width
 * @param {{ press: (key: string) => void, help: () => void, written: boolean }} on `written` says that a ? would go in the text
 */
export function hintsRow({ part, info = "", ways }, width, { press, help, written }) {
  const last = { text: paint(90, written ? "all the keys" : "? all the keys"), run: help, keeps: true };
  let room = width - Bun.stringWidth(last.text);
  const parts = [];
  const add = (text, style, run) => {
    room -= Bun.stringWidth(text) + GAP.length;
    parts.push({ text: paint(style, text), ...(run && { run, keeps: true }) }, paint(90, GAP));
  };
  add(short(clean(part), Math.max(0, room - GAP.length)), 1);
  if (info) add(short(clean(info), Math.max(0, Math.floor(room / 3))), 90);
  for (const { text, key, run = key && (() => press(key)) } of ways.slice(0, KEYS)) {
    if (Bun.stringWidth(text) + GAP.length > room) break;
    add(clean(text), key || !run ? 90 : "4;90", run);
  }
  return rowOf(...parts, last);
}
