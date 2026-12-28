/**
 * The blocks of a page that a link can go to with [[page#^id]]: a paragraph, an item of a list, a quote, a code or a table. Its id is written at
 * its end, or alone below it, and is only seen where the page is written. The browser loads this file too.
 */
import { parseMarkdown, placesOf } from "./markdown.js";

const ID = /(?:^|\s+)\^([a-z\d-]+)\s*$/i;
const ALONE = /^\s*\^([a-z\d-]+)\s*$/i;
export const isId = (id) => /^[a-z\d-]+$/i.test(id);
const HAS_ITS_LINE = ["quote", "code", "table"]; // at their end the id would be a part of them
const textIn = ({ spans, text, blocks = [], items = [], rows = [] }) => spans?.map((span) => span.text).join("") ?? text ?? [...blocks, ...items.flatMap((item) => item.blocks), ...rows.flat().map((cell) => ({ spans: cell }))].map(textIn).join(" ");

/**
 * @typedef {{ type: string, id?: string, at: number, end: number, last?: number, mark?: { line: number, from: number }, source: string, text: string }} Block it goes from the line `at` to
 * the one before `end`. `last` is the line that has the id at its end, `mark` where the id is, `source` what is written without the id, and `text` how it is read
 * @returns {Block[]} also the headings, the rules and the whole lists, which have an id only if somebody wrote it
 */
export function blocksIn(text) {
  const lines = text.split("\n");
  const places = placesOf(text);
  const all = [];

  function add(type, at, end, last, read) {
    const [found, id] = last === undefined ? [] : lines[last].match(ID) ?? [];
    const written = lines.slice(at, last === undefined ? end : last + 1);
    if (id) written.push(written.pop().slice(0, -found.length));
    all.push({ type, id: id?.toLowerCase(), at, end, last, mark: id && { line: last, from: lines[last].length - found.length }, source: written.join("\n").trimEnd(), text: id ? read.replace(ID, "") : read });
  }

  /** Each item, and after it the ones that are inside. */
  function addItems({ items }, inside, from) {
    for (const [i, { blocks }] of items.entries()) {
      const { at, size, places: within } = inside[i];
      const start = from + at;
      const last = blocks[0]?.type === "paragraph" ? start + within[0].at + within[0].size - 1 : undefined;
      add("item", start, start + size, last, last === undefined ? "" : textIn(blocks[0]));
      for (const [j, block] of blocks.entries()) if (block.type === "list") addItems(block, within[j].items, start);
    }
  }

  let above; // what an id alone is of
  for (const [i, block] of parseMarkdown(text).entries()) {
    const { at, size, items } = places[i];
    const [, id] = above && size === 1 && block.type === "paragraph" ? lines[at].match(ALONE) ?? [] : [];
    if (id) {
      if (!above.id) Object.assign(above, { id: id.toLowerCase(), mark: { line: at, from: 0 } });
      continue;
    }
    add(block.type, at, at + size, ["paragraph", "heading"].includes(block.type) ? at + size - 1 : undefined, textIn(block));
    above = all.at(-1);
    if (items) addItems(block, items, 0);
  }
  return all;
}

export const blockOf = (text, id) => blocksIn(text).find((block) => block.id === id.toLowerCase());

/** The ones that can get an id. */
function markable(text) {
  const count = text.split("\n").length;
  return blocksIn(text).filter(({ type, last, end, source }) => source.trim() && (HAS_ITS_LINE.includes(type) ? end <= count : last !== undefined && type !== "heading"));
}

function hashOf(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36).padStart(6, "0").slice(-6);
}

/**
 * What a link can go to. One without an id says which one it would get, always the same, and `mark` is what markBlock() needs to write it.
 * @returns {{ id: string, text: string, mark?: { source: string, nth: number, id: string } }[]} `nth` is which one of the ones with the same words
 */
export function linkableBlocks(text) {
  const ids = new Set(blocksIn(text).map(({ id }) => id));
  const seen = new Map();
  return markable(text).map(({ id, source, text: read }) => {
    const nth = seen.get(source) ?? 0;
    seen.set(source, nth + 1);
    if (id) return { id, text: read };
    let made = hashOf(`${nth} ${source}`);
    while (ids.has(made)) made = hashOf(`${made} ${source}`);
    ids.add(made);
    return { id: made, text: read, mark: { source, nth, id: made } };
  });
}

function write(text, { type, last, end }, id) {
  const lines = text.split("\n");
  if (HAS_ITS_LINE.includes(type)) lines.splice(end, 0, "", `^${id}`, ...(lines[end]?.trim() ? [""] : []));
  else lines[last] = lines[last].replace(/\s*$/, (after) => ` ^${id}${after.includes("\r") ? "\r" : ""}`);
  return lines.join("\n");
}

/** Writes an id. @returns {{ id: string, text: string } | { left: number }} the one that it already had if it had one. If the block is not there, `left` is which one it is in what goes after this text */
export function markBlock(text, { source, nth, id }) {
  const same = markable(text).filter((block) => block.source === source);
  const block = same[nth];
  if (!block) return { left: nth - same.length };
  return block.id ? { id: block.id, text } : { id, text: write(text, block, id) };
}

/** The `ids` that others wrote in `was` and who was writing did not see go again to their blocks: by their words or, if no block came or went, by their place. */
export function withIds(text, was, ids) {
  const before = markable(was);
  for (const id of ids) {
    const at = before.findIndex((block) => block.id === id);
    if (at < 0 || blockOf(text, id)) continue;
    const now = markable(text);
    const { source, type } = before[at];
    const nth = before.slice(0, at).filter((block) => block.source === source).length;
    const block = now.filter((one) => one.source === source)[nth] ?? (now.length === before.length && now[at].type === type ? now[at] : undefined);
    if (block && !block.id) text = write(text, block, id);
  }
  return text;
}

/** A text of a page as it is read. It has the same lines. */
export function withoutIds(text) {
  if (!text.includes("^")) return text;
  const lines = text.split("\n");
  for (const { mark } of blocksIn(text)) if (mark) lines[mark.line] = lines[mark.line].slice(0, mark.from);
  return lines.join("\n");
}

/** The text of one block, with what is inside of it. */
export function blockText(text, { at, end }) {
  const lines = withoutIds(text).split("\n").slice(at, end);
  const indent = lines[0].search(/\S/);
  return lines.map((line) => line.slice(Math.min(indent, line.search(/\S|$/)))).join("\n").trimEnd();
}

/** What parseMarkdown() says of a page, where the blocks and the items that have an id have it in `id`, and it is not in their words. */
export function parsePage(text) {
  const all = parseMarkdown(text);
  if (!text.includes("^")) return all;

  function read(block) {
    if (block.type === "list") return { ...block, items: block.items.map(({ blocks, ...item }) => {
      const [first, ...rest] = blocks.map((one) => ["list", "paragraph"].includes(one.type) ? read(one) : one);
      if (first?.type !== "paragraph") return { ...item, blocks };
      const { id, ...words } = first;
      return { ...item, id, blocks: [words, ...rest] };
    }) };
    const last = block.type === "paragraph" || block.type === "heading" ? block.spans.at(-1) : undefined;
    const [found, id] = last && Object.keys(last).length === 1 ? last.text.match(ID) ?? [] : [];
    if (!id) return block;
    const words = last.text.slice(0, -found.length);
    return { ...block, id: id.toLowerCase(), spans: [...block.spans.slice(0, -1), ...(words ? [{ text: words }] : [])] };
  }

  const blocks = [];
  for (const block of all.map(read)) {
    const above = blocks.at(-1);
    if (!above || !block.id || block.spans.length) blocks.push(block);
    else if (!above.id) blocks[blocks.length - 1] = { ...above, id: block.id };
  }
  return blocks;
}
