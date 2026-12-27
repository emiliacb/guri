/** The last conversations, over the text while none is open. */
import { rowOf } from "./hits.js";
import { paint } from "./markdown.js";
import { clean, fit, tint } from "./text.js";

const MOST = 84; // columns
const LEAST = 56; // for one group beside the other
const GAP = 4;

/** One of them: its name and when, and below the last words. */
function talkRows({ id, name, text, when }, width, isPicked, color, open) {
  const mark = name[0] === "@" && color ? tint(color, "@") : paint(90, name[0]);
  const title = fit(clean(name.slice(1)), Math.max(1, width - Bun.stringWidth(when) - 4));
  const words = fit(`   ${clean(text).replace(/\n/g, " ")}`, width);
  const rows = isPicked ? [paint(7, ` ${name[0]} ${title} ${when}`), paint(7, words)] : [` ${mark} ${title} ${paint(90, when)}`, paint(90, words)];
  return rows.map((row) => rowOf({ text: row, run: () => open(id) }));
}

/**
 * From the top, so nothing moves when the lists over the text need room, unless the picked one would not be seen.
 * @param {any[]} groups what recent() of the navigation gives
 * @param {number} width
 * @param {number} height
 * @param {{ picked?: number, colorOf: (name: string) => string | undefined, open: (id: number) => void }} options
 * @returns {import("./hits.js").Row[]}
 */
export function recentRows(groups, width, height, { picked, colorOf, open }) {
  const whole = Math.min(width - 2, MOST);
  const isWide = whole >= LEAST;
  const size = isWide ? Math.floor((whole - GAP) / 2) : whole;
  const columns = groups.map(({ title, rows }) => rows.length ? [paint(90, fit(` ${title}`, size)), ...rows.flatMap((one) => talkRows(one, size, one.id === picked, colorOf(one.name.slice(1).split("/")[0]), open))] : []);
  const [first, second] = columns;
  const gap = " ".repeat(GAP);
  const lines = !isWide ? [...first, ...(first.length && second.length ? [""] : []), ...second]
    : Array.from({ length: Math.max(first.length, second.length) }, (_, i) => rowOf(first[i] ?? " ".repeat(size), gap, second[i] ?? ""));
  const ends = groups.map(({ rows }, i) => {
    const at = rows.findIndex(({ id }) => id === picked);
    return at < 0 ? 0 : (isWide || !i ? 0 : lines.length - second.length) + at * 2 + 3;
  });
  const start = " ".repeat(Math.floor((width - whole) / 2));
  const above = Math.max(0, Math.min(Math.floor(height / 5), height - lines.length));
  return [...Array(above).fill(""), ...lines.slice(Math.max(0, ...ends.map((end) => end - height))).map((line) => rowOf(start, line)), ...Array(height).fill("")].slice(0, height);
}
