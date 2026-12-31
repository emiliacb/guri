/** The nodes of a text with Markdown. */
import { MISSING, copiedCode, isMissing, parseMarkdown, partsOf, splitEmbeds, splitLinks } from "/ui.js";
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { pictureNode, stickerNode } from "./images.js";
import { withHint } from "./tooltip.js";

const STYLES = { code: "code", strike: "s", italic: "em", bold: "strong" };

function spanNode({ text, href, ...styles }) {
  const node = Object.keys(STYLES).filter((style) => styles[style]).reduce((inside, style) => element(STYLES[style], "", inside), text);
  return href ? Object.assign(element("a", "", node), { href, title: href, target: "_blank", rel: "noreferrer", draggable: false }) : node; // a drag selects its text
}

/** With `previews` some addresses show something. In a page, where one alone is only a text, they have no `hasLinks`. */
const spanNodes = (spans, previews) => !previews ? spans.map(spanNode)
  : partsOf(spans).flatMap(({ address, spans: all }) => address ? previews.node(address, all.map(({ text }) => text).join("")) : all.map(({ bare, href, ...span }) => spanNode(bare && !previews.hasLinks ? span : { ...span, href })));

/** copy.js copies its `code` with a click. */
const copyNode = (code) => Object.assign(button("copy", "icon-button copy-code", icon("copy")), { ariaLabel: "Copy", code });

const DRAW = {
  paragraph: ({ spans }, previews) => element("p", "", ...spanNodes(spans, previews)),
  heading: ({ level, spans }, previews) => element(`h${level}`, "", ...spanNodes(spans, previews)),
  code: ({ language, text }) => element("div", "code", language ? element("small", "", language) : "", element("pre", "wide", element("code", "", text)), copiedCode(text).trim() ? copyNode(copiedCode(text)) : ""),
  quote: ({ blocks }, previews) => element("blockquote", "", ...markdownNodes(blocks, previews)),
  rule: () => element("hr"),
  list: ({ ordered, items }, previews) => element(ordered ? "ol" : "ul", "", ...items.map(({ mark, apart, blocks, id }) => {
    const nodes = markdownNodes(blocks, previews);
    const label = element("span", "mark", `${mark} `);
    if (blocks[0]?.type === "paragraph") nodes[0].prepend(label);
    else nodes.unshift(label);
    return Object.assign(element("li", apart ? "apart" : "", ...nodes), { block: id });
  })),
  table: ({ align, rows }, previews) => element("div", "wide", element("table", "", ...rows.map((cells, i) => element("tr", "", ...cells.map((spans, column) => {
    const cell = element(i ? "td" : "th", "", ...spanNodes(spans.map(({ preview, ...span }) => span), previews)); // there is no room for one
    cell.style.textAlign = align[column] ?? "left";
    return cell;
  }))))),
};

/** @param {string | import("/ui.js").Block[]} content a text, or what parseMarkdown() says of it @param {any} [previews] of a page, what createPagePreviews() gives, and of a message, its inMessages() */
export const markdownNodes = (content, previews) => (typeof content === "string" ? parseMarkdown(content) : content).map((block) => {
  const node = DRAW[block.type](block, previews);
  node.classList.toggle("apart", block.apart);
  node.block = block.id;
  return node;
});

/** A message or, with the `parse` of one, a page, with the images that the gateway says that it has, or its sticker. */
export function messageNodes(app, { text, images = {}, sticker }, previews, parse = parseMarkdown) {
  if (sticker) return [stickerNode(app, text, sticker)];
  const names = Object.keys(images);
  if (!names.length) return markdownNodes(parse(text), previews);
  return text.split(new RegExp(`\\[image (${names.join("|")})\\]`)).flatMap((piece, i) => i % 2 ? pictureNode(app, piece, images[piece]) : markdownNodes(parse(piece.trim()), previews));
}

/** Says of the button of a link whether its page is there, which nobody knows until the `pages` arrive. */
export function markMissing(node, pages) {
  const missing = isMissing(pages, { name: node.page });
  node.classList.toggle("missing", missing);
  node.parentElement.payload = { text: missing ? MISSING : node.textContent === node.to ? "" : node.to };
}

function linkNode(link, pages) {
  const node = Object.assign(button("run", "page-link", link.words), { to: link.to, page: link.name });
  const hinted = withHint(node, "");
  markMissing(node, pages);
  return hinted;
}

/**
 * Puts a button in the place of each link to a page, but not in a code. With `embeds`, which is what embeds.js draws them with, the ones with a ! show the page where there is room.
 * @returns {HTMLButtonElement[]} also the ones that open what is shown, but not the ones in it
 */
export function linkPages(node, pages, embeds) {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walker.nextNode()) if (walker.currentNode.data.includes("[[") && !walker.currentNode.parentElement.closest("code")) texts.push(walker.currentNode);
  return texts.flatMap((text) => {
    const nodeOf = (part) => typeof part === "string" ? part : linkNode(embeds?.own(part) ?? part, pages);
    const parts = !embeds || text.parentElement.tagName !== "P" ? splitLinks(text.data).map(nodeOf)
      : splitEmbeds(text.data).flatMap((part) => typeof part === "string" ? splitLinks(part).map(nodeOf) : embeds.node(embeds.own(part)) ?? nodeOf(part));
    text.replaceWith(...parts);
    return parts.flatMap((part) => typeof part === "string" ? [] : [...part.querySelectorAll(":scope > :is(.open, .page-link)")]);
  });
}

/**
 * What was selected. A message that is whole gives its text as it was written, and a part of one what is seen.
 * @param {Selection} selection it changes
 * @param {{ message: any, node: Element }[]} messages
 */
export function selectedText(selection, messages) {
  if (!selection.rangeCount) return "";
  const all = selection.getRangeAt(0).cloneRange();
  const rest = all.cloneRange();
  const parts = [];

  function read(range) {
    selection.removeAllRanges();
    selection.addRange(range);
    parts.push(String(selection).trim());
  }

  for (const { message: { content }, node } of messages) {
    const body = node.querySelector(".text");
    if (content.child || !content.text || !all.intersectsNode(body)) continue;
    const part = document.createRange();
    part.selectNodeContents(body);
    if (all.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(all.startContainer, all.startOffset);
    if (all.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(all.endContainer, all.endOffset);
    if (String(part).trim() !== body.textContent.trim()) continue;
    const before = rest.cloneRange();
    before.setEndBefore(body); // empty if it starts inside
    read(before);
    parts.push(content.text);
    rest.setStartAfter(body); // the same if it ends inside
  }
  if (!parts.length) return String(selection);
  read(rest);
  return parts.filter(Boolean).join("\n");
}
