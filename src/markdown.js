/**
 * The Markdown of a message as plain data, for any UI to draw. Nothing fails and no word is lost: what is not Markdown, or not yet, is text.
 * It is stricter than the standard with what agents write all the time: src/*.js, some_file, __init__, #channel.
 *
 * The browser loads this file too, so it cannot use anything of Bun.
 */

/** @typedef {{ text: string, bold?: true, italic?: true, strike?: true, code?: true, href?: string, bare?: true, preview?: true }} Span the text can have line breaks. A link is `bare` if it is only an address, which a page shows as a text, and a `preview` if it is written as ![words](address) */
/** @typedef {{ mark: string, apart: boolean, blocks: Block[] }} Item its mark is "•", a number as it was written, or a box: ☐ or ☑ */
/**
 * With `apart` there was an empty line above it. The first row of a table is its head.
 * @typedef {{ apart: boolean } & (
 *   { type: "paragraph", spans: Span[] } | { type: "heading", level: number, spans: Span[] } | { type: "code", language: string, text: string } |
 *   { type: "list", ordered: boolean, items: Item[] } | { type: "quote", blocks: Block[] } | { type: "rule" } |
 *   { type: "table", align: ("left" | "center" | "right")[], rows: Span[][][] }
 * )} Block
 */

const MAX_DEPTH = 10; // of lists and quotes
const KNOWN = 1_000; // texts that are not parsed again

// ─── Inside a line ───────────────────────────────────────────────────────────────────────────────

const MARK = /(?<!`)(`+)(?!`)(.*?[^`])\1(?!`)|(?<!\\)(?:\\\\)+(?=\])|\\[*_`~[\]#]|`+|!?\[|\]|[*_~]+|<(?:https?:\/\/|mailto:)[^\s<>]+>|(?<![\p{L}\p{N}])(?:https?:\/\/|mailto:)[^\s<>"`]+/gisu; // a code goes to the first ` that are as many, and a ] after a \\ is not escaped
const BRACKET = /(?<!`)(`+)(?!`).*?[^`]\1(?!`)|(?<!\\)(?:\\\\)+(?=\])|\\[*_`~[\]#]|[[\]]/gs; // the same codes and escapes as MARK, or a link could begin and never end
const ADDRESS = /^(?:https?:\/\/|mailto:)[^\s/]/i;
/** Whether a text is an address that a link of a message can go to. */
export const isAddress = (text) => ADDRESS.test(text);
const TARGET = /\((?:<([^<>\s]+)>|((?:[^\s()<>]|\([^\s()<>]*\))+))\)/y;
// Letters of the languages that put spaces between words: in the others a mark can go right next to one.
const GLUED = /[\p{Lu}\p{Ll}\p{Lt}\p{N}/\\.@#$=&%+^]/u; // before a mark that would open
const GOES_ON = /^(?:[\p{Lu}\p{Ll}\p{Lt}\p{N}/\\]|\.[\p{L}\p{N}])/u; // after one that would close

/** The links, by where their [ is. `inside` is the text up to their ], so nothing in one goes past it. */
function linksOf(text) {
  const links = new Map();
  const open = [];
  for (const { 0: mark, index } of text.matchAll(BRACKET)) {
    if (mark === "[") open.push(index);
    else if (mark === "]" && open.length) {
      const start = open.pop();
      TARGET.lastIndex = index + 1;
      const [whole = "", inside, bare] = TARGET.exec(text) ?? [];
      const href = inside ?? bare ?? "";
      if (isAddress(href)) links.set(start, { href, close: index, end: index + 1 + whole.length, inside: text.slice(0, index + 1) });
    }
  }
  return links;
}

/** Without what ends the sentence and not the address. */
function trimAddress(address) {
  let end = address.length;
  let extra = address.split(")").length - address.split("(").length;
  while (/[.,;:!?'*_~\])]/.test(address[end - 1] ?? "")) {
    if (address[end - 1] === ")" && extra-- <= 0) break;
    end--;
  }
  return address.slice(0, end);
}

/** @returns {Span[]} */
function spansOf(text) {
  const links = linksOf(text);
  const pieces = []; // a text, or a mark with the `left` of it that styles nothing, and the styles that it turns on and off
  const open = { "*": [], _: [], "~": [] };
  let words = 0; // how many texts with a space there were
  let link;
  let at = 0;

  function add(piece) {
    if (/\s/.test(piece.text ?? "")) words++;
    pieces.push({ on: [], off: [], href: link?.href, preview: link?.preview, ...piece });
    return pieces.at(-1);
  }

  /** Marks that are together, like **_, open and close with what is around all of them. */
  function addMarks(marks, index) {
    const [before = " ", after = " "] = [text[index - 1], text[index + marks.length]];
    const closes = /\S/.test(before) && !GOES_ON.test(text.slice(index + marks.length, index + marks.length + 2));
    const opens = /\S/.test(after) && !GLUED.test(before) && !text.startsWith("/*", index + marks.length);

    for (const [run] of marks.matchAll(/\*+|_+|~+/g)) {
      const [char] = run;
      const piece = add({ char, left: run.length, words });
      if (char === "~" ? run.length !== 2 : run.length > 3) continue;
      while (closes && piece.left && open[char].length) {
        const start = open[char].at(-1);
        const size = Math.min(2, piece.left, start.left);
        if (run === "__" && start.words === words) break; // __init__
        const style = char === "~" ? "strike" : size === 2 ? "bold" : "italic";
        start.on.push(style);
        piece.off.push(style);
        piece.left -= size;
        start.left -= size;
        if (!start.left) open[char].pop();
      }
      if (opens && piece.left && !(run === "*" && (before === after || /[.,;:!?/\\|)\]}>=&]/.test(after)))) open[char].push(piece);
    }
  }

  for (;;) {
    MARK.lastIndex = at;
    const { 0: mark, 2: code, index } = MARK.exec(link?.inside ?? text) ?? { 0: "", index: text.length };
    if (index > at) add({ text: text.slice(at, index) });
    if (!mark) break;
    at = index + mark.length;
    if (code) add({ code: true, text: /^ .*\S.* $/s.test(code) ? code.slice(1, -1) : code });
    else if (mark.endsWith("[") && !link && links.has(at - 1)) link = { ...links.get(at - 1), from: pieces.length, ...(mark[0] === "!" && { preview: true }) };
    else if (mark === "]" && link?.close === index) {
      if (link.from === pieces.length) add({ text: link.href });
      at = link.end;
      link = undefined;
    } else if (/^[*_~]/.test(mark)) addMarks(mark, index);
    else if (mark[0] === "<") add({ text: mark.slice(1, -1), ...(!link && { href: mark.slice(1, -1) }) });
    else if (/^[hm]/i.test(mark)) {
      const address = trimAddress(mark);
      add({ text: address, ...(!link && isAddress(address) && { href: address, bare: true }) });
      at = index + address.length;
    } else add({ text: mark[0] === "\\" ? mark.slice(1) : mark });
  }

  const styles = { bold: 0, italic: 0, strike: 0 };
  const spans = [];
  for (const { text: written, char, left, on, off, code, href, bare, preview } of pieces) {
    for (const style of off) styles[style]--;
    const shown = written ?? char.repeat(left);
    const span = { ...Object.fromEntries(Object.keys(styles).filter((style) => styles[style]).map((style) => [style, true])), ...(code && { code }), ...(href && { href }), ...(bare && { bare }), ...(preview && { preview }) };
    const last = spans.at(-1);
    if (last && ["bold", "italic", "strike", "code", "href", "bare", "preview"].every((key) => last[key] === span[key])) last.text += shown;
    else if (shown) spans.push({ text: shown, ...span });
    for (const style of on) styles[style]++;
  }
  return spans;
}

/** A code as it is copied, without the empty lines that it ends with. */
export const copiedCode = (text) => text.replace(/\n+$/, "");

/** The code blocks of a text, also the ones in a quote or a list, in the order that they are read. @returns {Extract<Block, { type: "code" }>[]} */
export const codesOf = (blocks) => blocks.flatMap((block) => block.type === "code" ? [block] : codesOf(block.blocks ?? block.items?.flatMap((item) => item.blocks) ?? []));

// ─── The lines ───────────────────────────────────────────────────────────────────────────────────

const HEADING = /^ {0,3}(#{1,6}) +(\S.*)/;
const RULE = /^ {0,3}(?:(?:- *){3,}|(?:\* *){3,}|(?:_ *){3,})$/;
const FENCE = /^ *(`{3,}|~{3,})([^`]*)$/;
const QUOTE = /^ {0,3}>(?: |$)/;
const ITEM = /^( *)([-*]|\d{1,9}[.)]) +(?=\S)/;

/** The lines from one to the first that is something, and that one is not among them. */
function linesUntil(lines, from, isEnd) {
  let end = from;
  while (end < lines.length && !isEnd(lines[end])) end++;
  return lines.slice(from, end);
}

const indentOf = (line) => line.search(/\S|$/);
const closesFence = (line, fence) => line.trim().length >= fence.length && line.trim() === fence[0].repeat(line.trim().length);

/** The text of each cell. A | inside a code or after a \ does not separate. */
function cellsOf(line) {
  const cells = [""];
  for (const [part] of line.trim().replace(/^\|/, "").matchAll(/\\\||`+[^`]*`+|\||[^|\\`]+|./g)) {
    if (part === "|") cells.push("");
    else cells[cells.length - 1] += part.replace(/\\\|/g, "|");
  }
  if (cells.length > 1 && !cells.at(-1).trim()) cells.pop();
  return cells.map((cell) => cell.trim());
}

/** A tab is two columns, except in what a code says, which is copied as it is. */
const spaced = (line) => line.replace(/\t/g, "  ");

/** A line without its first columns, with the tabs that are after them. */
function cut(line, columns) {
  let at = 0;
  let left = columns;
  for (; left > 0 && at < line.length; at++) left -= line[at] === "\t" ? 2 : 1;
  return (left < 0 ? " " : "") + line.slice(at); // the other column of a tab that was cut in two
}

/** The lines of an item of a list: what is more to the right than its mark, and a code to its end even if it is not. */
function bodyOf(lines, raw, start, indent, inner) {
  const body = [cut(raw[start], inner)];
  let fence = spaced(body[0]).match(FENCE)?.[1];
  let size = 1; // without the empty lines at the end
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!fence && line.trim() && indentOf(line) <= indent) break;
    body.push(cut(raw[i], Math.min(indentOf(line), inner)));
    if (!fence) fence = line.match(FENCE)?.[1];
    else if (closesFence(line, fence)) fence = undefined;
    if (line.trim()) size = body.length;
  }
  return body.slice(0, size);
}

/** @param {Place[]} [places] gets where each block is @returns {Block[]} */
function blocksOf(raw, depth = 0, places = []) {
  const lines = raw.map(spaced);
  const blocks = [];
  let apart = false;
  let at = 0;

  function add(block, size, items) {
    blocks.push({ ...block, apart: apart && blocks.length > 0 });
    places.push({ at, size, items });
    apart = false;
  }

  /** Something that starts at a line, and how many it takes. Nothing if it is only text. */
  function read(line) {
    const [, marks, title] = line.match(HEADING) ?? [];
    if (marks) return [{ type: "heading", level: marks.length, spans: spansOf(title.trimEnd()) }, 1];
    if (RULE.test(line)) return [{ type: "rule" }, 1];

    const [, fence, language] = line.match(FENCE) ?? [];
    if (fence) {
      const code = linesUntil(lines, at + 1, (one) => closesFence(one, fence)).map((one, i) => cut(raw[at + 1 + i], Math.min(indentOf(one), indentOf(line))));
      return [{ type: "code", language: language.trim(), text: code.join("\n") }, code.length + 2];
    }

    const under = line.includes("|") && lines[at + 1]?.includes("|") ? cellsOf(lines[at + 1]) : [];
    if (under.length && under.every((cell) => /^:?-+:?$/.test(cell)) && cellsOf(line).length === under.length) {
      const align = under.map((cell) => !cell.endsWith(":") ? "left" : cell.startsWith(":") ? "center" : "right");
      const rows = [line, ...linesUntil(lines, at + 2, (one) => !one.includes("|"))];
      return [{ type: "table", align, rows: rows.map((row) => cellsOf(row).map(spansOf)) }, rows.length + 1];
    }

    if (depth === MAX_DEPTH) return undefined;
    if (QUOTE.test(line)) {
      const quoted = linesUntil(lines, at, (one) => !QUOTE.test(one));
      return [{ type: "quote", blocks: blocksOf(raw.slice(at, at + quoted.length).map((one) => one.replace(/^ {0,3}>(?: |(?=\t)|$)/, "")), depth + 1) }, quoted.length];
    }
    return ITEM.test(line) ? readList() : undefined;
  }

  function readList() {
    const items = [];
    const inside = [];
    const isOrdered = (mark) => /\d/.test(mark);
    let ordered;
    let next = at;
    for (let i = at; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const [start, indent, mark] = lines[i].match(ITEM) ?? [];
      if (!mark || RULE.test(lines[i]) || (items.length && isOrdered(mark) !== ordered)) break;
      const body = bodyOf(lines, raw, i, indent.length, start.length);
      const [box, state] = body[0].match(/^\[([ xX])\]\s+(?=\S)/) ?? [""];
      ordered = isOrdered(mark);
      body[0] = body[0].slice(box.length);
      const marks = [ordered ? mark : !box && "•", box && (state === " " ? "☐" : "☑")];
      const within = [];
      items.push({ mark: marks.filter(Boolean).join(" "), apart: i > next, blocks: blocksOf(body, depth + 1, within) });
      inside.push({ at: i, size: body.length, places: within });
      next = i + body.length;
      i = next - 1;
    }
    return [{ type: "list", ordered, items }, next - at, inside];
  }

  while (at < lines.length) {
    const line = lines[at];
    const last = blocks.at(-1);
    const [block, size, items] = line.trim() ? read(line) ?? [] : [];
    if (block) add(block, size, items);
    else if (!line.trim()) apart = true;
    else if (last?.type === "paragraph" && !apart) {
      last.lines.push(line.trimEnd());
      places.at(-1).size++;
    } else add({ type: "paragraph", lines: [line.trimEnd()] }, 1);
    at += size ?? 1;
  }
  return blocks.map(({ lines: written, ...block }) => written ? { ...block, spans: spansOf(written.join("\n")) } : block);
}

const linesOf = (text) => text.replace(/\r/g, "").split("\n");

/**
 * Where each block of parseMarkdown() is. A code that does not end has one line more than there are.
 * @typedef {{ at: number, size: number, items?: { at: number, size: number, places: Place[] }[] }} Place in lines, and in an item from where it starts
 * @returns {Place[]}
 */
export function placesOf(text) {
  const places = [];
  blocksOf(linesOf(text), 0, places);
  return places;
}

const known = new Map();

/** @param {string} text @returns {Block[]} the same ones for the same text, so nobody can change them */
export function parseMarkdown(text) {
  if (!known.has(text)) {
    if (known.size === KNOWN) known.clear();
    known.set(text, blocksOf(linesOf(text)));
  }
  return known.get(text);
}

/** One line without the marks of Markdown, for where there is only room for a text. */
export const plainText = (text) => text.replace(/!?\[([^[\]\n]*)\]\(((?:https?:\/\/|mailto:)[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)\)/gi, (_, words, address) => words.trim() || address).replace(/^\s*(?:#{1,6}|>|[-*]|```\w*)\s|\*\*|`/gm, "").replace(/\s+/g, " ").trim();
