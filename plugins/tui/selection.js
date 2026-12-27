/** What the mouse selected on the screen, and what of it is copied. */
import { HANG, SOFT } from "./markdown.js";

/** The part of a row between two columns, without colors. A wide character counts if it starts inside. */
function columns(row, from, to = Infinity) {
  let column = 0;
  let text = "";
  let start;
  for (const { segment } of new Intl.Segmenter().segment(Bun.stripANSI(row))) {
    if (column >= from && column < to) {
      start ??= column;
      text += segment;
    }
    column += Bun.stringWidth(segment);
  }
  return { text, start: start ?? from };
}

const markOf = (row) => [SOFT, HANG].find((one) => row.includes(one));
/** What goes before the text of a row: its indent, or a name. */
const leadOf = (row) => Bun.stripANSI(row.slice(0, Math.max(0, row.indexOf(markOf(row)))));

/** What the mouse selected in each row, from one point to the other, both included. */
export function selectedParts(rows, { from, to }) {
  const [a, b] = from.row < to.row || (from.row === to.row && from.column <= to.column) ? [from, to] : [to, from];
  return rows.slice(a.row, b.row + 1).map((row, i) => {
    const lead = leadOf(row);
    const indent = /[^ │]/.test(lead) ? 0 : lead.length; // a name can be copied
    const start = Math.max(indent, i ? 0 : a.column);
    return { row: a.row + i, soft: markOf(row) === SOFT, ...columns(row, start, a.row + i === b.row ? b.column + 1 : Infinity) };
  });
}

/** The ones of these parts that are still on the screen, where they are now: they go up and down with the conversation. */
export function movedParts(rows, parts) {
  const plain = rows.map((row) => Bun.stripANSI(row));
  let best = [];
  for (const by of rows.flatMap((_, i) => [i, -i])) {
    const seen = parts.map((part) => ({ ...part, row: part.row + by })).filter(({ row, start, text }) => text.trim() && plain[row]?.includes(text) && columns(rows[row], start, start + Bun.stringWidth(text)).text === text);
    if (seen.length > best.length) best = seen;
  }
  return best;
}

/**
 * The selected text, with the lines that the width had cut in one piece again. A message that is whole gives its text as it was written.
 * @param {string[]} rows
 * @param {{ from: { row: number, column: number }, to: { row: number, column: number } }} selection
 * @param {{ start: number, end: number, text: string }[]} messages the ones with all their rows on the screen
 */
export function selectedText(rows, selection, messages) {
  let parts = selectedParts(rows, selection);
  for (const { start, end, text } of messages) {
    const first = markOf(rows[start]) ? start : start + 1; // a name in a row of its own
    const mine = parts.filter(({ row }) => row >= first && row < end);
    const [head, last] = [mine[0], mine.at(-1)];
    const edge = Bun.stringWidth(leadOf(rows[first]));
    if (mine.length < end - first || head.start > edge || last.text.trimEnd() !== columns(rows[end - 1], last.start).text.trimEnd()) continue;
    const name = columns(rows[first], head.start, edge).text.replace(/[ │]+$/, "").trim();
    parts = parts.filter((part) => part === head || !mine.includes(part)).map((part) => part === head ? { row: first, whole: true, text: name ? `${name} ${text}` : text } : part);
  }
  return parts.map(({ text, soft, whole }, i) => (i && !soft ? "\n" : "") + (whole || parts[i + 1]?.soft ? text : text.trimEnd())).join("");
}
