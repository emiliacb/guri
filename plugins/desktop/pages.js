/** Pages that people and agents write together: the one that is open. */
import { when } from "guri/ui";
import { around, button, col, dot, quietLink, row, text } from "./elements.js";
import { markdownNodes } from "./markdown.js";
import { linesOf } from "./chats.js";
import { said } from "./views.js";

/** The text, where each heading is something to go to. */
function bodyNodes(app, { text: message }, chosen) {
  let headings = 0;
  return markdownNodes(app, message.content, `part ${message.id}`).map((node, i) => {
    if (node.role !== "heading") return node;
    const key = `heading ${headings++}`;
    return col({ pt: i && 4, wide: true }, col({ key, wide: true, chosen: key === chosen }, key === chosen && around(4, 8), node));
  });
}

/** What the page says, or the `form` where it is written again in its place. */
function textNodes(app, page, { form, chosen }) {
  const { text: message, body, changed } = page;
  const about = changed ? `${body.edited ? "Changed" : "Written"} by ${changed.by}, ${when(changed.at)}` : " "; // its room is there, or the first text would go down when it is saved
  const isChosen = chosen === "text" && !form;
  return col({ key: "part text", wide: true, chosen: isChosen }, isChosen && around(4, 8),
    row({ pt: 1.5, pb: 16 }, body.edited ? quietLink(about, ["center", "follow", "text", "h"], 12.5, { key: "page changes", help: "What it said before" }) : text(about, { size: 12.5, color: "quiet" })),
    form?.field ?? (body.text && col({ wide: true, gap: 8 }, bodyNodes(app, page, chosen))));
}

/**
 * @param {any} app
 * @param {any} view what is shown() in the center
 * @param {{ edits: any, naming: any, chosen?: string }} how `naming` is the name that is being written, and `chosen` what the keys are on
 */
export function pagesTree(app, { pages, page, ...view }, { edits, chosen }) {
  const { state } = app;
  const here = pages.find(({ channel }) => channel === state.channel) ?? pages[0];
  const ring = (id) => id === chosen && { ring: true };
  const small = (title) => text(title, { size: 12, weight: 600, color: "quiet" });
  const linked = (list) => ({ title, text: about }, i) => row({ key: `row ${list} ${i}`, gap: 10, py: 3, radius: 4, wide: true, group: true, role: "button", label: title, ...ring(`row ${list} ${i}`), do: ["center", "follow", `row ${list} ${i}`] },
    text(title, { size: 13, cut: true, shrink: true, ...(about && { maxw: 150 }) }), about && text(about, { size: 13, color: "quiet", cut: true, grow: 1, basis: 0, shrink: true }));
  const work = app.work(state.channel);
  const chats = page?.chats ?? [];
  const form = page && edits.isOn(page.text) ? edits.pageForm() : undefined;
  const top = here && row({ gap: 12, wide: true }, text(page?.title ?? here.title, { size: 28, line: 33.6, weight: 600, track: -0.022, wrap: true, grow: 1, basis: 0, shrink: true, role: "heading" }), page && row({ minw: 122, end: true }, form?.buttons ?? button("Edit", ["center", "write"], "", { small: true }))); // as wide as Cancel and Save, so the title keeps its lines
  const restore = page?.archived && row({ gap: 10, pt: 10, wide: true, flow: true }, text("This page is archived.", { color: "quiet" }), button("Bring it back", ["center", "follow", "restore"], "", { small: true, key: "restore", ...ring("restore") }));
  const words = page && textNodes({ ...app, chosen, pages }, page, { form, chosen });
  const below = [
    (!form || view.failed) && said(view, page && !view.failed ? { size: 15, line: 24 } : { pt: 11.5 }),
    chats.length > 0 && col({ pt: 4, wide: true }, linesOf(app, chats, chats.find(({ id }) => `chat ${id}` === chosen)?.id)),
    work && row({ gap: 8, pt: 12, role: "status" }, dot("good", { pulse: true, w: 8, h: 8 }), text(`${work.bot} is working on this page`, { color: "quiet" })),
    page?.lists.length > 0 && col({ pt: 32, wide: true }, col({ h: 1, wide: true, fill: "line" }), row({ middle: false, flow: true, gap: 24, pt: 14, wide: true }, page.lists.map(({ title, rows }, list) => col({ grow: 1, basis: 260, shrink: true }, col({ pb: 6 }, small(title)), rows.map(linked(list)))))),
  ];
  const key = `page of ${here?.channel}`;
  // While it is written only the text scrolls, so its title and what comes late are always seen. What is below has the room that is left.
  const center = form ? col({ grow: 1, basis: 0, tall: true, pt: 28, pb: 8 }, row({ px: 8, wide: true }, top), col({ key, scroll: "y", shrink: true, wide: true, px: 8, pb: 8 }, words), col({ px: 8, wide: true }, form.late), col({ key: "below the text", scroll: "y", grow: 1, basis: 0, wide: true, px: 8 }, below))
    : col({ key, scroll: "y", grow: 1, basis: 0, tall: true, px: 8, pt: 28, pb: 40 }, here && col({ wide: true, together: true }, top, restore, words, below));
  return row({ key: "pages", middle: false, grow: 1, basis: 0, wide: true, center: true, px: 12 }, row({ middle: false, grow: 1, maxw: 760, tall: true }, center));
}
