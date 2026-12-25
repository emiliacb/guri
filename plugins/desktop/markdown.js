/** The text of a message, as the nodes that draw it. */
import { parseMarkdown } from "guri/ui";
import { act, col, row, text } from "./elements.js";

const SIZE = 15;
const WIDEST = 600; // a longer line is hard to read, but a code or a table needs the room
const HEADINGS = [{ size: 19.05, track: -0.01 }, { size: 16.95 }];
const LINK = /\[\[([^[\]\n]+)\]\]/; // to another page, in one
const IMAGE = /\[image ([0-9a-f]{16}\.jpg)\]/;

const isPage = ({ pages }) => Boolean(pages); // only pages.js gives them

/** A name in the text of a page goes to that page. */
function linked(app, run) {
  if (run.mono || run.do || !LINK.test(run.s) || !isPage(app)) return [run];
  return run.s.split(LINK).flatMap((s, i) => i % 2 ? [{ ...run, s, ...(!app.pages.some(({ link }) => link === s.trim().toLowerCase()) ? { color: "quiet", dashed: true, under: "quiet", help: "There is no page with this name. A click makes it" } : { color: "accent", under: "accent" }), ...(app.chosen === `link ${s.trim()}` && { fill: "selected" }), do: ["center", "follow", `link ${s.trim()}`] }] : s ? [{ ...run, s }] : []);
}

const runsOf = (app, spans) => spans.flatMap(({ text: s, bold, italic, strike, code, href }) => linked(app, {
  s, ...(bold && { weight: 650 }), ...(italic && { italic }), ...(strike && { strike }), ...(code && { mono: true, fill: "code" }), ...(href && { do: ["open", href], under: "quiet", help: href }),
}));

const lineOf = (app) => isPage(app) ? 24 : 22.5;

const written = (app, spans, props) => ({ t: "text", runs: runsOf(app, spans), size: SIZE, line: lineOf(app), color: "text", wrap: true, pretty: true, select: true, wide: true, ...props });

/** Each column is as wide as its longest text if they all fit, and else they share the room. */
function tableNode(app, rows) {
  const columns = rows[0].map((_, column) => rows.map((cells) => cells[column] ?? []));
  const longest = columns.map((cells) => Math.max(...cells.map((spans) => spans.map((span) => span.text).join("").length)));
  const cell = (spans, i, props) => col({ pt: 5, pb: 5, pr: 20, wide: true, ...props, ...(i < rows.length - 1 && { pb: 6, sides: [0, 0, 1, 0] }) }, written(app, spans, i ? {} : { weight: 650 }));
  if (longest.every((length) => length < 50) && longest.reduce((sum, length) => sum + length * 8 + 20, 0) < 700) return row({ middle: false }, columns.map((cells) => col({ minw: 75 }, cells.map((spans, i) => cell(spans, i)))));
  return col({ wide: true }, rows.map((cells, i) => row({ middle: false, wide: true }, cells.map((spans) => cell(spans, i, { grow: 1, basis: 0, shrink: true, tall: true })))));
}

function blockNode(app, block, key) {
  if (block.type === "paragraph") return written(app, block.spans);
  if (block.type === "heading") {
    const look = block.level === 1 && isPage(app) ? { size: 17, weight: 600, track: -0.01 } : { size: SIZE, weight: 650, ...HEADINGS[block.level - 1] };
    return written(app, block.spans, { ...look, line: look.size * 1.4, role: "heading", level: block.level });
  }
  if (block.type === "rule") return col({ h: 1, wide: true, fill: "line" });
  if (block.type === "quote") return row({ middle: false, gap: 12, wide: true }, col({ w: 2, fill: "line" }), col({ grow: 1, basis: 0, shrink: true, gap: 8 }, nodesOf(app, block.blocks, key)));
  if (block.type === "code") return col({ wide: true, group: true, fill: "raised", border: "line", radius: 10, py: 1 },
    block.language && text(block.language, { size: 12, line: 15.6, color: "quiet", px: 13, pt: 7 }),
    col({ scroll: "x", key: `${key} code`, wide: true, px: 13, py: 9 }, text(block.text, { mono: true, size: 13.05, line: 20.2275, select: true })),
    row({ pin: [5, 5, null, null], hovered: true }, act("copy", "Copy", ["copy", block.text], { fill: "raised", key: `${key} copy` })));
  if (block.type === "list") return col({ wide: true }, block.items.map((item, i) => row({ middle: false, wide: true, ...(item.apart && { pt: 6 }) },
    text(item.mark, { size: SIZE, line: lineOf(app), tabular: true, color: "quiet", minw: block.ordered ? 24 : 18.75 }),
    col({ grow: 1, basis: 0, shrink: true }, nodesOf(app, item.blocks, `${key}.${i}`).map((node, at) => item.blocks[at].apart ? col({ pt: 6, wide: true }, node) : node)))));
  return tableNode(app, block.rows);
}

const nodesOf = (app, blocks, key) => blocks.map((block, i) => blockNode(app, block, `${key}/${i}`));

/**
 * @param {any} app
 * @param {string} source
 * @param {string} key of the message, so each code has its own
 * @returns {any[]} its images are the ones that imagesOf() names
 */
export function markdownNodes(app, source, key) {
  return source.split(IMAGE).flatMap((piece, i) => {
    if (i % 2) return [{ t: "image", key: `${key} image ${i}`, name: piece, maxw: 420, maxh: 320, radius: 10, label: "An image" }];
    const blocks = piece.trim() ? parseMarkdown(piece.trim()) : [];
    return nodesOf(app, blocks, `${key} ${i}`).map((node, at) => ["code", "table"].includes(blocks[at].type) ? node : { ...node, maxw: WIDEST });
  });
}

const textsIn = (nodes) => nodes.flatMap((node) => node.select ? [node] : textsIn(node.in ?? []));

/**
 * What the mouse selected in a conversation. A message that is whole gives its text as it was written, and a part of one what is seen.
 * @param {{ text: string, texts: { path: string, text: string, whole: boolean }[] }} selection what the program says
 * @param {any[]} messages
 */
export function selectedText(app, { text, texts }, messages) {
  const found = Object.entries(Object.groupBy(texts, ({ path }) => path.match(/message (\d+)\//)?.[1] ?? ""));
  const sourceOf = ([id, parts]) => {
    const source = messages.find((one) => String(one.id) === id)?.content.text ?? "";
    return parts.every(({ whole }) => whole) && parts.length === textsIn(markdownNodes(app, source, "")).length ? source : undefined;
  };
  return found.some(sourceOf) ? found.map((one) => sourceOf(one) ?? one[1].map((part) => part.text).join("\n")).join("\n") : text;
}

export const imagesOf = (source) => source.split(IMAGE).filter((_, i) => i % 2);
