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
function selectedParts(rows, { from, to }) {
  const [a, b] = from.row < to.row || (from.row === to.row && from.column <= to.column) ? [from, to] : [to, from];
  return rows.slice(a.row, b.row + 1).map((row, i) => {
    const lead = leadOf(row);
    const indent = /[^ │]/.test(lead) ? 0 : lead.length; // a name can be copied
    const start = Math.max(indent, i ? 0 : a.column);
    return { row: a.row + i, soft: markOf(row) === SOFT, ...columns(row, start, a.row + i === b.row ? b.column + 1 : Infinity) };
  });
}

/** The message where what is selected starts, which takes it up and down. What is out of the messages has none. */
const anchorOf = (texts, parts) => texts.find(({ start, end }) => parts.some(({ row, text }) => text.trim() && row >= start && row < end));

/** The parts of a selection that are still on the screen, where they are now. */
function movedParts(rows, { parts, anchor }, texts) {
  const now = anchor && texts.find(({ id }) => id === anchor.id);
  if (anchor && !now) return [];
  const by = anchor ? now.start - anchor.start : 0;
  return parts.map((part) => ({ ...part, row: part.row + by })).filter(({ row, start, text }) => text.trim() && rows[row] !== undefined && columns(rows[row], start, start + Bun.stringWidth(text)).text === text);
}

/**
 * The selected text, with the lines that the width had cut in one piece again. A message that is whole gives its text as it was written.
 * @param {string[]} rows
 * @param {{ from: { row: number, column: number }, to: { row: number, column: number } }} selection
 * @param {{ start: number, end: number, text: string }[]} messages the ones with all their rows on the screen
 */
function selectedText(rows, selection, messages) {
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

/**
 * What the mouse selects, until it is copied, something is typed or its text is not seen any more.
 * @param {() => string} placeNow what the screen shows, because the same text can be in another place
 * @param {any} [now] while the mouse drags it goes `from` a point `to` another one, and then it has its `text`, its `parts`, their `anchor` and their `place`
 */
export function createSelection(placeNow, now) {
  const partsIn = ({ rows, texts }) => now?.parts ? movedParts(rows, now, texts) : now?.moved ? selectedParts(rows, now) : [];

  return {
    partsIn,
    text: () => now?.text,
    /** What the next screen starts with, when this one opens again. */
    kept: () => now?.parts && now,
    /** The screen stays still while the mouse drags. */
    isDragged: () => Boolean(now?.to),
    clear() { now = undefined; },
    begin(point) { now = { from: point, to: point, moved: false }; },
    move(point) { if (point.row !== now.to.row || point.column !== now.to.column) Object.assign(now, { to: point, moved: true }); },
    /** The mouse lets it go. Says whether it was a drag, and not a click. */
    end({ rows, texts, messages }) {
      const { moved = false } = now ?? {};
      const text = moved ? selectedText(rows, now, messages) : "";
      const parts = text.trim() && selectedParts(rows, now);
      now = parts ? { text, parts, anchor: anchorOf(texts, parts), place: placeNow() } : undefined;
      return moved;
    },
    /** Whether it goes, because its text is not on the screen. */
    leaves(shown) {
      if (!now?.parts || (now.place === placeNow() && partsIn(shown).length)) return false;
      now = undefined;
      return true;
    },
  };
}
