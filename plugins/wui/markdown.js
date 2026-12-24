/** The nodes of a text with Markdown. */
import { parseMarkdown } from "/ui.js";
import { element } from "./element.js";

const STYLES = { code: "code", strike: "s", italic: "em", bold: "strong" };

function spanNode({ text, href, ...styles }) {
  const node = Object.keys(STYLES).filter((style) => styles[style]).reduce((inside, style) => element(STYLES[style], "", inside), text);
  return href ? Object.assign(element("a", "", node), { href, title: href, target: "_blank", rel: "noreferrer", draggable: false }) : node; // a drag selects its text
}

const spanNodes = (spans) => spans.map(spanNode);

const DRAW = {
  paragraph: ({ spans }) => element("p", "", ...spanNodes(spans)),
  heading: ({ level, spans }) => element(`h${level}`, "", ...spanNodes(spans)),
  code: ({ language, text }) => element("div", "code", language ? element("small", "", language) : "", element("pre", "wide", element("code", "", text))),
  quote: ({ blocks }) => element("blockquote", "", ...markdownNodes(blocks)),
  rule: () => element("hr"),
  list: ({ ordered, items }) => element(ordered ? "ol" : "ul", "", ...items.map(({ mark, apart, blocks }) => {
    const nodes = markdownNodes(blocks);
    const label = element("span", "mark", `${mark} `);
    if (blocks[0]?.type === "paragraph") nodes[0].prepend(label);
    else nodes.unshift(label);
    return element("li", apart ? "apart" : "", ...nodes);
  })),
  table: ({ align, rows }) => element("div", "wide", element("table", "", ...rows.map((cells, i) => element("tr", "", ...cells.map((spans, column) => {
    const cell = element(i ? "td" : "th", "", ...spanNodes(spans));
    cell.style.textAlign = align[column] ?? "left";
    return cell;
  }))))),
};

/** @param {string | import("/ui.js").Block[]} content a text, or what parseMarkdown() says of it */
export const markdownNodes = (content) => (typeof content === "string" ? parseMarkdown(content) : content).map((block) => {
  const node = DRAW[block.type](block);
  node.classList.toggle("apart", block.apart);
  return node;
});

/** Where the boxes that scroll sideways are, to leave the new ones at the same place after drawing them again. */
export function keepSideways(node) {
  const boxes = () => [...node.querySelectorAll(".wide")];
  const places = boxes().map(({ scrollLeft }) => scrollLeft);
  return () => boxes().forEach((box, i) => { if (places[i]) box.scrollLeft = places[i]; });
}
