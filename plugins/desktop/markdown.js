/** The text of a message, as the nodes that draw it. */
import { MISSING, PICTURE, copiedCode, isMissing, leadsToPicture, parseMarkdown, parsePage, partsOf, previewPath, splitEmbeds, splitLinks } from "guri/ui";
import { CORNER, act, col, iconButton, row, stickerNode, text } from "./elements.js";

const SIZE = 15;
export const WIDEST = 600; // a longer line is hard to read, but a code or a table needs the room
const HEADINGS = [{ size: 19.05, track: -0.01 }, { size: 16.95 }];
const LARGEST = { width: 420, height: 320 }; // of an image
const STICKER = 160;
const LARGEST_PREVIEW = { width: WIDEST, height: 480 }; // as Rubric draws it
const CARD = { h: 103, maxw: 510 }; // the same, with the space around it

const isPage = (app) => Boolean(app.isPage);

/** With `pages`, which gives the ones that there are, a link goes to one. */
function linked(app, run) {
  if (run.mono || run.do || !app.pages || !run.s.includes("[[")) return [run];
  const pages = app.pages();
  return splitLinks(run.s).map((link) => {
    if (typeof link === "string") return { ...run, s: link };
    const part = app.embeds?.own(link) ?? link;
    const missing = isMissing(pages, part);
    return { ...run, s: part.words, ...(missing ? { color: "faint", under: "faint", help: MISSING } : { color: "link", under: "faint", ...(part.words !== part.to && { help: part.to }) }), ...(app.chosen === `link ${part.to}` && { fill: "selected", under: missing ? "faint" : "text" }), do: ["center", "link", part.to] };
  });
}

const runsOf = (app, spans) => spans.flatMap(({ text: s, bold, italic, strike, code, bare, href }) => linked(app, {
  s, ...(bold && { weight: 650 }), ...(italic && { italic }), ...(strike && { strike }), ...(code && { mono: true, fill: "sunk" }), ...(href && !(bare && isPage(app)) && { do: ["open", href], color: "link", under: "faint", help: href }),
}));

const lineOf = (app) => isPage(app) ? 24 : 22.5;

const written = (app, spans, props) => ({ t: "text", runs: runsOf(app, spans), size: SIZE, line: lineOf(app), color: "read", wrap: true, anywhere: true, pretty: true, select: true, wide: true, ...props });

const wordsOf = (spans) => spans.map(({ text }) => text).join("");

/** What an address shows: its picture, or its card, which Rubric draws and asks for. */
function previewNode(app, { address, spans }, key) {
  const words = wordsOf(spans);
  const card = app.previews.card(address);
  const largest = isPage(app) ? LARGEST_PREVIEW : PICTURE;
  if (card === undefined && !isPage(app)) return col({ key: `${key} waits`, wide: true, ...(leadsToPicture(address) ? { h: PICTURE.height, maxw: PICTURE.width, radius: CORNER.large, fill: "hover" } : CARD), nears: ["preview", address] }); // its space, until it is near the screen and arrives
  if (!card?.isPicture) return { t: "card", key: `${key} card`, path: previewPath(address), words, target: address };
  const { width = 16 * largest.height / 9, height = largest.height } = card;
  return { ...imageNode(app, card.picture, [width, height], `${key} picture`, largest), fill: undefined, label: words, help: address, do: ["open", address], instead: written(app, spans) };
}

/** What a link with a ! before shows of its page, with a line at its left and a button that opens it. Nothing if it is only a link. */
function embedNode(app, link, key) {
  const { isLink, isMissing: isLost, title, text: source, images, inside } = app.embeds.find(link);
  if (isLink) return undefined;
  if (isLost) return text(`“${link.to}” was not found`, { size: SIZE, line: lineOf(app), color: "quiet", wrap: true });
  const [first, ...rest] = [title && text(title, { size: SIZE, line: lineOf(app), weight: 650, wrap: true }), ...(source ? markdownNodes({ ...app, embeds: inside, chosen: undefined }, { text: source, images }, key) : [])].filter(Boolean);
  const start = first?.isCode ? { ...first, in: [...first.in.slice(0, -1), { ...first.in.at(-1), pr: 36 }] } : first && col({ pr: 36, wide: true }, first); // a code has both buttons in its corner
  return row({ middle: false, gap: 12, wide: true, embeds: true }, col({ w: 2, fill: "line" }),
    col({ grow: 1, basis: 0, shrink: true, gap: 8 }, start, rest), // the button is over the first line, so the rest is as wide as what is around
    row({ pin: first?.isCode ? [7, 7, null, null] : [0, 0, null, null] }, act("arrow-right", `Open ${link.to}`, ["center", "link", link.to], { key: `${key} open` })));
}

/** The spans of a text, and apart what each link with a ! before shows. */
function withEmbeds(app, spans, key) {
  const parts = [{ spans: [] }];
  for (const span of spans) {
    const isPlain = Object.keys(span).length === 1;
    for (const piece of isPlain ? splitEmbeds(span.text) : [span.text]) {
      const embed = typeof piece !== "string" && embedNode(app, app.embeds.own(piece), `${key} embed ${parts.length}`);
      if (embed) parts.push({ embed }, { spans: [] });
      else parts.at(-1).spans.push({ ...span, text: typeof piece === "string" ? piece : `[[${piece.to}|${piece.words}]]` });
    }
  }
  return parts.filter((part) => part.embed || part.spans.length);
}

/** A text with its previews and what it shows of other pages between its words. */
function withPreviews(app, spans, key, props) {
  const apart = app.embeds && !props && spans.some(({ text: said }) => said.includes("![[")) ? withEmbeds(app, spans, key) : [{ spans }];
  const parts = apart.flatMap((part) => part.embed || !app.previews ? [part] : partsOf(part.spans, (address) => app.previews.card(address) !== null));
  if (!parts.some(({ address, embed }) => address || embed)) return written(app, spans, props);
  const said = parts.map((part) => part.address || part.embed ? part : { spans: part.spans.map((span, i, { length }) => ({ ...span, text: i && i < length - 1 ? span.text : i ? span.text.trimEnd() : length > 1 ? span.text.trimStart() : span.text.trim() })) });
  const isWide = parts.some(({ embed }) => embed); // as a code is, and then only its words are not
  const narrow = (node) => isWide && node ? col({ wide: true, maxw: WIDEST }, node) : node;
  return col({ wide: true, isWide }, said.map((part, i) => part.embed ?? narrow(part.address ? previewNode(app, part, `${key} ${i}`) : wordsOf(part.spans).trim() && written(app, part.spans, props))));
}

const MAX_COLUMNS = 50; // each row has a cell in every column, so without it a short message with one very wide row takes all the memory

/** A row can have more cells than the header, or fewer. */
function tableNode(app, { rows, align }, key) {
  const columns = Math.min(MAX_COLUMNS, rows.reduce((most, { length }) => Math.max(most, length), 0));
  const cell = (spans, i, column) => {
    if (!spans) return col({});
    const anywhere = i > 0 && spans.some(({ code }) => code); // a long code is cut, and not as wide as it is
    return col({ pt: 5, pb: 5, pr: 20, minw: anywhere ? 165 : 75, ...(i < rows.length - 1 && { pb: 6, sides: [0, 0, 1, 0] }) }, written(app, spans, { ...(!i && { weight: 650 }), anywhere, mid: align[column] === "center", right: align[column] === "right" }));
  };
  const table = { ...col({ scroll: "x", drags: true, key: `${key} table`, shrink: true, px: 14, py: 2, radius: CORNER.large, fill: "sunk", shadow: "sunk" }, rows.flatMap((cells, i) => Array.from({ length: columns }, (_, column) => cell(cells[column], i, column)))), t: "table", columns };
  return row({ wide: true }, table);
}

/** The button has its own column, so no text goes below it, also one that is scrolled. */
function codeNode(app, { language, text: code }, key) {
  const copy = copiedCode(code);
  const button = `${key} copy`;
  return row({ isCode: true, wide: true, middle: false, group: true, fill: "sunk", shadow: "sunk", radius: CORNER.large },
    col({ grow: 1, basis: 0, shrink: true },
      language && text(language, { size: 12, line: 15.6, color: "quiet", px: 12, pt: 7 }),
      col({ scroll: "x", drags: true, key: `${key} code`, wide: true, px: 12, py: 9 }, text(code.replace(/\t/g, "  "), { mono: true, size: 13.05, line: 20.2275, color: "read", select: true }))),
    copy.trim() && col({ pt: 4, pr: 4, hovered: true }, iconButton(app.state?.copied === button ? "check" : "copy", app.state?.copied === button ? "Copied" : "Copy", ["code", button, copy], { size: 14, key: button })));
}

function blockNode(app, block, key) {
  if (block.type === "paragraph") return withPreviews(app, block.spans, key);
  if (block.type === "heading") {
    const look = block.level === 1 && isPage(app) ? { size: 17, weight: 600, track: -0.01 } : { size: SIZE, weight: 650, ...HEADINGS[block.level - 1] };
    return withPreviews(app, block.spans, key, { ...look, line: look.size * 1.4, color: "text", role: "heading", level: block.level });
  }
  if (block.type === "rule") return col({ h: 1, wide: true, fill: "line" });
  if (block.type === "quote") return row({ middle: false, gap: 12, wide: true }, col({ w: 2, fill: "line" }), col({ grow: 1, basis: 0, shrink: true, gap: 8 }, nodesOf(app, block.blocks, key)));
  if (block.type === "code") return codeNode(app, block, key);
  if (block.type === "list") return col({ wide: true }, block.items.map((item, i) => row({ ...(item.id && { key: `block ${item.id}` }), middle: false, wide: true, ...(item.apart && { pt: 6 }) },
    text(item.mark, { size: SIZE, line: lineOf(app), tabular: true, color: "quiet", minw: block.ordered ? 24 : 18.75 }),
    col({ grow: 1, basis: 0, shrink: true }, nodesOf(app, item.blocks, `${key}.${i}`).map((node, at) => item.blocks[at].apart ? col({ pt: 6, wide: true }, node) : node)))));
  return tableNode(app, block, key);
}

/** A block of a page with an id has it in its key, for the links that go to it. A heading has its own. */
const nodesOf = (app, blocks, key) => blocks.map((block, i) => {
  const node = blockNode(app, block, `${key}/${i}`);
  return block.id && block.type !== "heading" ? col({ key: `block ${block.id}`, wide: true, isWide: node.isWide }, node) : node;
});

/** In the middle of what is wider, as wide as a text is read at the most. */
export const middle = (node) => node && row({ wide: true, center: true }, col({ grow: 1, shrink: true, maxw: WIDEST }, node));

/** It has its place before it arrives, and is its name if it cannot be read. */
export function imageNode(app, name, [width, height], key, largest = LARGEST) {
  const scale = Math.min(1, largest.width / width, largest.height / height);
  return { t: "image", key, name, maxw: width * scale, maxh: height * scale, radius: Math.min(CORNER.large, Math.min(width, height) * scale / 3.5), fill: "hover", label: "An image", instead: text(`[image ${name}]`, { size: SIZE, line: lineOf(app), color: "read", wrap: true, anywhere: true, maxw: WIDEST }) };
}

/**
 * @param {any} app
 * @param {{ text: string, images?: Record<string, [number, number]>, sticker?: string }} content of a message, with the images that the gateway says that it has, or its sticker
 * @param {string} key of the message, so each code has its own
 * @returns {any[]}
 */
export function markdownNodes(app, { text: source, images = {}, sticker }, key) {
  if (sticker) return [stickerNode(source, sticker, STICKER, { key: `${key} sticker` })];
  const names = Object.keys(images);
  return (names.length ? source.split(new RegExp(`\\[image (${names.join("|")})\\]`)) : [source]).flatMap((piece, i) => {
    if (i % 2) return [imageNode(app, piece, images[piece], `${key} image ${i}`)];
    const blocks = piece.trim() ? (isPage(app) ? parsePage : parseMarkdown)(piece.trim()) : [];
    return nodesOf(app, blocks, `${key} ${i}`).map((node, at) => node.isWide || ["code", "table"].includes(blocks[at].type) ? node : { ...node, maxw: WIDEST });
  });
}

const textsIn = (nodes) => nodes.flatMap((node) => node.select ? [node] : textsIn(node.in ?? []));

/**
 * What the mouse selected in a conversation. A message that is whole gives its text as it was written, and a part of one what is seen.
 * @param {{ text: string, texts: { path: string, text: string, whole: boolean }[] }} selection what the program says
 * @param {any[]} messages
 */
export function selectedText(app, { text, texts }, messages) {
  const found = Object.entries(Object.groupBy(texts, ({ path }) => path.match(/.*message (\d+)\//)?.[1] ?? ""));
  const sourceOf = ([id, parts]) => {
    const { text: source = "", images } = messages.find((one) => String(one.id) === id)?.content ?? {};
    return parts.every(({ whole }) => whole) && parts.length === textsIn(markdownNodes(app, { text: source, images }, "")).length ? source : undefined;
  };
  return found.some(sourceOf) ? found.map((one) => sourceOf(one) ?? one[1].map((part) => part.text).join("\n")).join("\n") : text;
}
