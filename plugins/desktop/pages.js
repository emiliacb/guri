/** Pages that people and agents write together: the one that is open. */
import { embedsOf, missingIn, shownName } from "guri/ui";
import { CORNER, around, button, col, dot, iconButton, lateNode, noteField, quietLink, row, text } from "./elements.js";
import { WIDEST, markdownNodes, middle } from "./markdown.js";
import { linesOf } from "./chats.js";
import { said } from "./views.js";
import { OUT } from "./format.js";
import { NOTE } from "./writer.js";

/** Over the title of a page, the line of its buttons. */
export const HEAD = 52;

const LIST = 201; // the titles at the side, from where they begin to the end of the buttons over them
const TITLES = 240; // with what is around them
const WIDE = 776; // the buttons of a table go out of the text

/** Of what scrolls around a page. */
export const pageKey = (channel) => `page of ${channel}`;

/** Edit goes to write, and Done goes back to reading. */
const modeButton = (isRead) => isRead
  ? iconButton("edit", "Edit", ["center", "write"], { key: "mode", help: "Edit", color: "quiet" })
  : button("Done", ["center", "done"], "", { small: true, key: "mode", minw: 64 });

/** `isOpen` says whether the list is at the side, and is nothing where the button opens a menu. */
const titlesButton = (isOpen) => iconButton("list", "On this page", ["center", "titles"], { key: "on this page", help: "On this page", color: isOpen ? "text" : "quiet", ...(isOpen !== undefined && { checked: isOpen }) });

/** Says which line of the text each node starts, so ui.rs can find it in the field. */
function markLines(nodes, text) {
  const lines = text.split("\n");
  let at = 0;
  const mark = (node) => {
    if (["table", "col"].includes(node.t) && node.scroll || node.embeds) return; // a table, a code or another page, which the field does not draw line by line
    const start = node.t === "text" && node.select && node.runs?.[0]?.s.trim().split("\n")[0].slice(0, 40);
    const line = start ? lines.findIndex((one, i) => i >= at && one.includes(start)) : -1;
    if (line >= 0) {
      node.key ??= `line ${line}`;
      at = line + 1;
    }
    node.in?.forEach((one) => one && mark(one));
  };
  nodes.forEach(mark);
  return nodes;
}

/** The text, where each heading is something to go to. */
function bodyNodes(app, { text: message }, text, chosen) {
  let headings = 0;
  return markLines(markdownNodes(app, { ...message.content, text }, `part ${message.id}`), text).map((node, i) => {
    if (node.role !== "heading") return node;
    const key = `heading ${headings++}`;
    return col({ pt: i && 4, wide: true }, col({ key, wide: true, chosen: key === chosen }, key === chosen && around(4, CORNER.medium), node));
  }).map(middle);
}

/** What the page says, or the field where it is `written`. */
function textNodes(app, page, { written, chosen }) {
  const { body, about } = page;
  const { isOpen, isHalf, canVerify, isPlain, text: words, fits } = written;
  const isChosen = chosen === "text" && !written.hasKeys;
  return col({ pt: 16, wide: true }, middle(col({ key: "part text", wide: true, chosen: isChosen }, isChosen && around(4, CORNER.medium),
    isOpen ? middle(noteField(NOTE, { label: page.title, fits, value: isPlain ? words : undefined, missing: Object.fromEntries(missingIn(app.pages(), words)) })) : words && col({ wide: true, gap: 8 }, bodyNodes(app, page, words, chosen)),
    body.text && middle(isHalf && isOpen ? col({ h: 26 }) : row({ minh: 26, pt: 7, flow: true, wide: true }, row({ pr: 12, shrink: true }, body.edited ? quietLink(about, ["center", "follow", "text", "h"], 12.5, { key: "page changes", shrink: true }) : text(about, { size: 12.5, color: "quiet", wrap: true, shrink: true })), canVerify && !isHalf && quietLink("Verify", ["center", "follow", "text", "v"], 12.5))))));
}

/**
 * @param {any} app
 * @param {any} view what is shown() in the center
 * @param {{ written?: any, chosen?: string, previews?: any, bar?: false | (() => any), isWide?: boolean, isClosed?: boolean, retyped?: any, room?: number, read?: number, was?: any[] }} how `written` is what update() of createWriting() says of the page, `chosen` what the keys are on, `bar` makes the one of the formats, `isWide` says that the titles go at the side, `isClosed` that the person closed them there, `retyped` is the field of another name in the place of the title, `read` is the one that is read and `was` what the window said of them
 */
export function pagesTree(app, { pages, page, ...view }, { written, chosen, previews, bar, isWide, isClosed, retyped, read, was, room }) {
  const { state } = app;
  const here = page ?? pages.find(({ channel }) => channel === state.channel);
  const ring = (id) => id === chosen && { ring: true };
  const small = (title) => text(title, { size: 12, weight: 600, color: "quiet" });
  const linked = (list) => ({ title, text: about }, i) => row({ key: `row ${list} ${i}`, gap: 10, py: 3, radius: CORNER.mark, wide: true, group: true, role: "button", label: title, ...ring(`row ${list} ${i}`), do: ["center", "follow", `row ${list} ${i}`] },
    text(title, { size: 13, cut: true, shrink: true, ...(about && { maxw: 150 }) }), about && text(about, { size: 13, color: "quiet", cut: true, grow: 1, basis: 0, shrink: true }));
  const work = app.work(state.channel);
  const chats = page?.chats ?? [];
  const key = pageKey(here?.channel);
  const name = text(here?.title, { size: 28, line: 33.6, weight: 600, track: -0.022, wrap: true, grow: 1, basis: 0, shrink: true, role: "heading" });
  const top = here && row({ key: "page title", gap: 12, wide: true },
    retyped || (page && !page.archived ? row({ key: "page name", grow: 1, basis: 0, shrink: true, role: "button", label: "Rename this page", do: ["retitle", here.channel] }, name) : name),
    page && row({ w: 122 })); // the buttons of the corner are over it
  const listed = isWide && !isClosed && page?.outline.length > 0;
  const taken = listed ? TITLES : 6; // the column of the titles, and what the text has at its other side
  // Nothing moves its buttons: not the list, and not the writing.
  const corner = page && row({ key: "page corner", pin: [8, 15, null, null], pad: 4, gap: 8, radius: CORNER.medium, fill: "back" }, written?.isHalf && !written.isOpen && row({ h: 28 }, text("Not saved", { size: 13, color: "warn" })), !page.archived && written?.isHalf && !written.isSaving && button("Cancel", ["center", "cancel"], "", { small: true, key: "cancel the change" }), row({ gap: 8, ...(listed && { w: LIST }) }, listed && row({ key: "titles name", h: 28, pl: 12, radius: CORNER.small, grow: 1, basis: 0, shrink: true, group: true, hover: "hover", role: "button", label: "On this page", do: ["center", "titles"] }, small("On this page")),
    !page.archived && modeButton(page.mode === "preview" && !written?.isHalf), page.outline.length > 0 && titlesButton(isWide ? !isClosed : undefined)));
  const restore = page?.archived && row({ gap: 10, pt: 10, wide: true, flow: true }, text("This page is archived.", { color: "quiet" }), button("Bring it back", ["center", "follow", "restore"], "", { small: true, key: "restore", ...ring("restore") }));
  const outline = page?.outline ?? [];
  const words = page && textNodes({ ...app, chosen, isPage: true, pages: () => pages, previews, embeds: embedsOf(app, { inPage: true }) }, page, { written, chosen: isWide && !isClosed && chosen?.startsWith("heading ") ? undefined : chosen }); // the list has the ring
  const spy = outline.length > 0 && { page: key, count: outline.length, was };
  const titleRow = ({ title }, i) => row({ key: `outline ${i}`, gap: 10, radius: CORNER.small, wide: true, hover: "glance", role: "link", label: title, ...ring(`heading ${i}`), do: ["center", "follow", `heading ${i}`] },
    col({ w: 2, tall: true, fill: i === read ? "text" : "line" }), text(title, { size: 13, line: 18, color: i === read ? "text" : "quiet", pr: 8, py: 4, wrap: true, shrink: true }));
  const aside = listed && col({ key: "titles", w: LIST, pin: [HEAD, 19, 12, null] }, col({ key: "titles list", scroll: "y", grow: 1, basis: 0, wide: true }, outline.map(titleRow)));
  const below = [
    (!written?.isOpen || view.failed) && middle(said(view, page && !view.failed ? { size: 15, line: 24 } : { pt: 11.5 })),
    chats.length > 0 && middle(col({ pt: 4, wide: true }, linesOf(app, chats, chats.find(({ id }) => `chat ${id}` === chosen)?.id))),
    work && middle(row({ gap: 8, pt: 12, role: "status" }, dot("good", { pulse: true, w: 8, h: 8 }), text(`${shownName(app, work.bot)} is working on this page`, { color: "quiet" }))),
    page?.lists.length > 0 && middle(col({ pt: 32, wide: true }, col({ h: 1, wide: true, fill: "line" }), row({ middle: false, flow: true, gap: 24, pt: 14, wide: true }, page.lists.map(({ title, rows }, list) => col({ grow: 1, basis: 260, shrink: true }, col({ pb: 6 }, small(title)), rows.map(linked(list))))))),
  ];
  // Where it can be written its bar does not scroll. What it says first starts where the text does, as in the page.
  const center = written?.isOpen ? col({ grow: 1, basis: 0, shrink: true, tall: true, pt: HEAD }, bar && row({ pb: 8, wide: true, center: true }, col({ grow: 1, shrink: true, maxw: WIDEST + 2 * OUT }, bar(Math.min(WIDEST + 2 * OUT, room - 6 - taken)))), col({ key, spy, scroll: "y", grow: 1, basis: 0, wide: true, px: OUT, pb: 40 }, middle(top), restore && middle(restore), words, below), col({ px: 6, wide: true }, middle(lateNode(NOTE, written))))
    : col({ key, spy, scroll: "y", grow: 1, basis: 0, tall: true, px: OUT, pt: HEAD, pb: 40 }, here && col({ wide: true, together: true }, middle(top), restore && middle(restore), words, below));
  return row({ key: "pages", middle: false, grow: 1, basis: 0, wide: true, center: true, pl: 6, pr: taken }, row({ middle: false, grow: 1, shrink: true, maxw: WIDE + 12, tall: true }, center), aside, corner);
}
