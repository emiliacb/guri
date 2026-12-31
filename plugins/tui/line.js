/** The small fields: one line that is edited in the place of a name, while the input keeps what was written in it. */
import { stepped } from "guri/ui";
import { inked } from "./colors.js";

const segmenter = new Intl.Segmenter();
export const NEWLINE = "\u{e000}"; // a line break inside the editor, which would take a real one as Enter
const ERASERS = ["\x7f", "\b", "\x1b[3~", "\x15", "\x17"];
const segments = (text) => [...segmenter.segment(text)].map(({ segment }) => segment);

/** The whole text is `selected` until a key comes, unless there is more to write after it. */
export const lineOf = (text = "") => ({ text, at: text.length, selected: Boolean(text) && !/[@#/]$/.test(text) });

/**
 * The line after what a key or a paste brings.
 * @param {{ text: string, at: number, selected?: boolean }} line `at` is where the cursor is
 * @param {string} typed
 * @param {boolean} [long] it keeps the line breaks, which come as a character that no text has
 */
export function typeIn(line, typed, long = false) {
  const { text, at, selected } = line;
  if (selected && ERASERS.includes(typed)) return lineOf();
  const [before, after] = [text.slice(0, at), text.slice(at)];
  const back = at - (segments(before).at(-1)?.length ?? 0);
  const next = at + (segments(after)[0]?.length ?? 0);
  const cut = (from, to) => ({ text: text.slice(0, from) + text.slice(to), at: from });

  switch (typed) {
    case "\x7f": case "\b": return cut(back, at);
    case "\x1b[3~": return cut(at, next);
    case "\x15": return cut(0, at);
    case "\x17": return cut(before.search(/\S*\s*$/), at);
    case "\x1b[D": case "\x1bOD": return { text, at: back };
    case "\x1b[C": case "\x1bOC": return { text, at: next };
    case "\x01": case "\x1b[H": return { text, at: 0 };
    case "\x05": case "\x1b[F": return { text, at: text.length };
  }
  const added = Bun.stripANSI(typed).replace(/[\x00-\x1f\x7f-\x9f]/g, "").replaceAll(NEWLINE, long ? "\n" : "").replace(/\p{Co}/gu, "");
  if (!added) return line;
  return selected ? { text: added, at: added.length } : { text: before + added + after, at: at + added.length };
}

/** The part of a written time that the arrows move: the one of the cursor, and at its end the day. */
const partAt = (at) => at <= 4 ? "FullYear" : at <= 7 ? "Month" : at <= 10 || at >= 16 ? "Date" : at <= 13 ? "Hours" : "Minutes";
/** The line of a time, with that part one more or less. */
export const moveTime = ({ text, at }, by) => ({ text: stepped(text, partAt(at), by), at });

/** The rows of a long text, cut between words, by where each one starts and ends in it. */
function rowsOf(text, width) {
  const rows = [];
  let [start, column, space] = [0, 0, 0];
  for (const { segment, index } of segmenter.segment(text)) {
    if (segment === "\n") {
      rows.push({ start, end: index });
      [start, column] = [index + 1, 0];
      continue;
    }
    const size = Bun.stringWidth(segment);
    if (column + size > width && segment !== " ") {
      const cut = space > start ? space : index;
      rows.push({ start, end: cut });
      [start, column] = [cut, Bun.stringWidth(text.slice(cut, index))];
    }
    column += size;
    if (segment === " ") space = index + 1;
  }
  return [...rows, { start, end: text.length }];
}
const rowAt = (rows, at) => rows.findLastIndex(({ start }) => start <= at);

/** The line with the cursor one row up or down, as it is seen in that width. */
export function moveIn(line, step, width) {
  const rows = rowsOf(line.text, width);
  const from = rowAt(rows, line.at);
  const to = rows[from + step];
  if (!to) return { text: line.text, at: step < 0 ? 0 : line.text.length };
  const column = segments(line.text.slice(rows[from].start, line.at)).length;
  return { text: line.text, at: to.start + segments(line.text.slice(to.start, to.end)).slice(0, column).join("").length };
}

/** A long text with the cursor, in up to that many rows around it. */
export function areaRows({ text, at }, width, height) {
  const rows = rowsOf(text, width - 1);
  const here = rowAt(rows, at);
  const first = Math.max(0, Math.min(here - Math.floor(height / 2), rows.length - height));
  return rows.slice(first, first + height).map(({ start, end }, i) => {
    const row = text.slice(start, end);
    return first + i === here ? lineRow({ text: row, at: Math.min(at, end) - start }, width) : row.trimEnd();
  });
}

/** As it is seen in a width, with the cursor. What does not fit is left out at the start, and then at the end. The `hint` is there while it is empty. */
export function lineRow({ text, at, selected }, width, hint = "") {
  if (selected && Bun.stringWidth(text) < width) return `\x1b[7m${text}\x1b[27m${" ".repeat(width - Bun.stringWidth(text))}`;
  const shown = text ? segments(text.slice(0, at)) : [];
  const [under = " ", ...after] = segments(text ? text.slice(at) : hint);
  while (Bun.stringWidth(shown.join("") + under) > width) shown.shift();
  let room = width - Bun.stringWidth(shown.join("") + under);
  const rest = after.filter((segment) => (room -= Bun.stringWidth(segment)) >= 0).join("");
  const space = " ".repeat(Math.max(0, width - Bun.stringWidth(shown.join("") + under + rest)));
  return `${shown.join("")}\x1b[7m${under}\x1b[27m${text || !rest ? rest : `\x1b[${inked(90)}m${rest}\x1b[39m`}${space}`;
}
