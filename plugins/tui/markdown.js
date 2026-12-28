/** The rows of a text with Markdown. */
import { inked } from "./colors.js";
import { codesOf, parseMarkdown, parsePage, partsOf } from "guri/ui";

export const HANG = "\x1b[0;0m"; // invisible: after the indent of a row, which is not copied
export const SOFT = "\x1b[0;0;0m"; // the same, in a row that continues the one above
const NARROW = 10; // columns that a text keeps, even without its indent
const CELL = 6; // the narrowest column of a table, and with less each cell goes in a row of its own

export const paint = (style, text) => `\x1b[${inked(style)}m${text}\x1b[0m`;
export const wrap = (text, width) => Bun.wrapAnsi(text, width, { hard: true, trim: false }).split("\n");

/** @typedef {{ lead: string, body: string, soft: boolean }} Row the `lead` is the part of the indent that is not copied */

const row = (body = "", soft = false) => ({ lead: "", body, soft });
const gap = ({ apart }) => apart ? [row()] : [];
const indentIn = (width, size) => width - size < NARROW ? 0 : size;
const largest = (sizes) => sizes.reduce((a, b) => Math.max(a, b), 0);
const sizeOf = (spans) => Bun.stringWidth(spans.map(({ text }) => text).join(""));
const bold = (spans) => spans.map((span) => ({ ...span, bold: true }));

/** Each link with its address after it, if its text is another one. */
const withAddresses = (spans) => spans.flatMap((span, i) => {
  if (!span.href || spans[i + 1]?.href === span.href) return [span];
  const first = spans.findLastIndex(({ href }, at) => at < i && href !== span.href) + 1;
  const label = spans.slice(first, i + 1).map(({ text }) => text).join("");
  return [span, ...(span.href.replace(/^mailto:/, "") === label.replace(/^mailto:/, "") ? [] : [{ text: ` (${span.href})` }])];
});

/** The spans of a page, where an address alone is a text, and a preview says what its address is called. In a message it is a link. */
const ofPage = (spans, titleOf, inMessage) => partsOf(spans).flatMap(({ address, spans: all }) => {
  const title = address && titleOf(address);
  return title ? [{ text: title, href: address }] : all.map(({ bare, href, ...span }) => bare && !inMessage ? span : { ...span, href });
});

/** @param {((address: string) => string | undefined) | undefined} titleOf of a page or a message, what each address is called if that is known */
function blocksOf(text, titleOf, inMessage = false) {
  const change = (block) => ({
    ...block, ...(block.spans && { spans: ofPage(block.spans, titleOf, inMessage) }), ...(block.rows && { rows: block.rows.map((row) => row.map((cell) => ofPage(cell, titleOf, inMessage))) }),
    ...(block.blocks && { blocks: block.blocks.map(change) }), ...(block.items && { items: block.items.map((item) => ({ ...item, blocks: item.blocks.map(change) })) }),
  });
  const blocks = (inMessage ? parseMarkdown : parsePage)(text);
  return titleOf ? blocks.map(change) : blocks;
}

function spanRows(spans, width, gray) {
  const left = spans.map((span) => ({ ...span }));

  /** The next characters, each one with its style. */
  function take(size) {
    let taken = "";
    while (size > 0 && left.length) {
      const [{ text, bold: strong, italic, strike, code, href }] = left;
      const style = [gray ? 90 : code && 36, strong && 1, italic && 3, href && !gray && !strong && 1, strike && 9].filter(Boolean).join(";");
      const part = text.slice(0, size);
      taken += style && part ? paint(style, part) : part;
      size -= part.length;
      if (part === text) left.shift();
      else left[0].text = text.slice(part.length);
    }
    return taken;
  }

  return spans.map(({ text }) => text).join("").split("\n").flatMap((line) => {
    const rows = wrap(line, width).map((part, i) => row(take(part.length), i > 0));
    take(1); // the line break
    return rows;
  });
}

function tableRows({ align, rows }, width, gray) {
  const cells = rows.map((one, i) => one.map((cell) => withAddresses(i ? cell : bold(cell))));
  const count = largest(cells.map((one) => one.length));
  const room = width - 3 * (count - 1);
  if (room < count * CELL) {
    const [head, ...others] = cells;
    const records = others.map((one) => one.flatMap((cell, i) => spanRows([...(head[i]?.length ? [...head[i], { text: ": ", bold: true }] : []), ...cell], width, gray)));
    return others.length ? records.flatMap((record, i) => [...gap({ apart: i > 0 }), ...record]) : head.flatMap((cell) => spanRows(cell, width, gray));
  }

  const sizes = Array.from({ length: count }, (_, i) => Math.max(1, largest(cells.map((one) => sizeOf(one[i] ?? [])))));
  for (let extra = sizes.reduce((a, b) => a + b, 0) - room; extra > 0; extra--) sizes[sizes.indexOf(largest(sizes))]--;
  const drawn = cells.map((one) => sizes.map((size, i) => spanRows(one[i] ?? [], size, gray)));
  const lined = drawn.some((one) => one.some(({ length }) => length > 1)); // so it is seen where each one ends
  const line = row(paint(90, sizes.map((size) => "─".repeat(size)).join("─┼─")));

  return drawn.flatMap((one, at) => {
    const lines = Array.from({ length: largest(one.map(({ length }) => length)) }, (_, i) => row(one.map((cell, column) => {
      const body = cell[i]?.body ?? "";
      const free = sizes[column] - Bun.stringWidth(body);
      const before = { right: free, center: Math.floor(free / 2) }[align[column]] ?? 0;
      return " ".repeat(before) + body + " ".repeat(free - before);
    }).join(paint(90, " │ "))));
    return at === 0 || (lined && at < drawn.length - 1) ? [...lines, line] : lines;
  });
}

const DRAW = {
  paragraph: ({ spans }, width, gray) => spanRows(withAddresses(spans), width, gray),
  heading: ({ spans }, width, gray) => spanRows(withAddresses(bold(spans)), width, gray),
  table: tableRows,
  rule: (_, width) => [row(paint(90, "─".repeat(width)))],
  code({ language, text }, width, gray) {
    const indent = indentIn(width, 2);
    const rows = [...(language ? spanRows([{ text: language }], width - indent, true) : []), ...spanRows([{ text: text.replace(/\t/g, "  "), code: true }], width - indent, gray)];
    return rows.map((one) => ({ ...one, lead: " ".repeat(indent) }));
  },
  quote({ blocks }, width, gray) {
    const indent = indentIn(width, 2);
    return rowsOf(blocks, width - indent, gray).map((one) => ({ ...one, lead: (indent ? paint(90, "│ ") : "") + one.lead }));
  },
  list: ({ items }, width, gray) => items.flatMap(({ mark, apart, blocks, id }) => {
    const label = gray ? paint(90, mark) : mark;
    const indent = indentIn(width, Bun.stringWidth(mark) + 1);
    const space = " ".repeat(indent);
    const [first = row(), ...others] = rowsOf(blocks, width - indent, gray);
    const start = indent ? [{ ...first, ...row(`${label} ${first.lead}${first.body}`), lead: "" }] : [row(label), first];
    start[0].id = id;
    return [...gap({ apart }), ...start, ...others.map((one) => one.soft || one.lead ? { ...one, lead: space + one.lead } : { ...one, body: space + one.body })];
  }),
};

/** @returns {Row[]} the ones of a code have it in `code`, and the first one of a block with an id has it in `id` */
const rowsOf = (blocks, width, gray) => blocks.flatMap((block) => {
  const rows = DRAW[block.type](block, width, gray);
  if (block.id) rows[0] = { ...rows[0], id: block.id };
  return [...gap(block), ...(block.type === "code" ? rows.map((one) => ({ ...one, code: block })) : rows)];
});

/** In which of the rows of a text each heading starts. */
export function headingsAt(text, width, titleOf) {
  let end = 0;
  return blocksOf(text, titleOf).flatMap((block) => {
    const at = end + gap(block).length;
    end = at + DRAW[block.type](block, width).length;
    return block.type === "heading" ? [at] : [];
  });
}

/**
 * @param {string} text without control characters
 * @param {number} width
 * @param {boolean} [gray] all of it
 * @param {(address: string) => string | undefined} [titleOf] as blocksOf() takes it
 * @param {boolean} [inMessage]
 * @param {number} [chosen] which of its codes is painted as chosen, in the order of codesOf()
 * @returns {string[]} each one with HANG or SOFT where what can be copied starts
 */
export function markdownRows(text, width, gray = false, titleOf, inMessage, chosen) {
  const blocks = blocksOf(text, titleOf, inMessage);
  const code = codesOf(blocks)[chosen];
  return rowsOf(blocks, width, gray).map((one) => one.lead + (one.soft ? SOFT : HANG) + (code && one.code === code ? paint(7, Bun.stripANSI(one.body)) : one.body));
}

/** In which of the rows of a text the block with that id starts, or -1. */
export const blockAt = (text, width, titleOf, id) => rowsOf(blocksOf(text, titleOf), width).findIndex((one) => one.id === id);

/** The rows of each code among the ones of markdownRows(), in the order of codesOf(). */
export function codeRows(text, width, titleOf, inMessage) {
  const blocks = blocksOf(text, titleOf, inMessage);
  const rows = rowsOf(blocks, width);
  return codesOf(blocks).map((code) => ({ start: rows.findIndex((one) => one.code === code), end: rows.findLastIndex((one) => one.code === code) + 1 }));
}
