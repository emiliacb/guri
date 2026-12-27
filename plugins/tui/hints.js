/** The line below the conversation: in which part the keys are, and what they do there. What it says is in navigation.hints(). */
import { rowOf } from "./hits.js";
import { paint } from "./markdown.js";
import { clean, short } from "./text.js";

const KEYS = 4; // that it says of a part
const GAP = " · ";

/**
 * Only the keys that fit whole are there, and the one that shows `all` of them always is.
 * @typedef {{ text: string, key?: string, run?: () => void }} Way
 * @param {{ part: string, info?: string, ways: Way[], all?: Way }} hints
 * @param {number} width
 * @param {(key: string) => void} press
 */
export function hintsRow({ part, info = "", ways, all }, width, press) {
  let room = width - (all ? Bun.stringWidth(all.text) + GAP.length : 0);
  const parts = [];
  const add = (text, style, run) => {
    if (parts.length) parts.push(paint(90, GAP));
    parts.push({ text: paint(style, text), ...(run && { run, keeps: true }) });
    room -= Bun.stringWidth(text) + GAP.length;
  };
  const addWay = ({ text, key, run = key && (() => press(key)) }) => add(clean(text), key || !run ? 90 : "4;90", run);

  add(short(clean(part), Math.max(0, room)), 1);
  if (info) add(short(clean(info), Math.max(0, Math.floor(room / 3))), 90);
  for (const way of ways.slice(0, KEYS)) {
    if (Bun.stringWidth(way.text) > room) break;
    addWay(way);
  }
  if (all) addWay(all);
  return rowOf(...parts);
}
