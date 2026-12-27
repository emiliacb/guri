/** Pages that people and agents write together: the names at the left, and the one that is open. */
import { when } from "guri/ui";
import { LOW, act, around, button, col, dot, icon, iconButton, quietLink, row, text } from "./elements.js";
import { markdownNodes } from "./markdown.js";
import { smallField } from "./naming.js";
import { linesOf } from "./tasks.js";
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
export function pagesTree(app, { pages, page, ...view }, { edits, naming, chosen }) {
  const { state } = app;
  const here = pages.find(({ channel }) => channel === state.channel) ?? pages[0];
  const ring = (id) => id === chosen && { ring: true };
  const field = (depth) => row({ h: 32, pl: depth * 14 + 2, pr: 2, wide: true }, smallField("naming", naming, ["name"], ["unname"]));
  const line = ({ name, title, channel, depth }) => {
    const isOpen = channel === here.channel;
    return naming?.renames === channel ? field(depth) : row({ pl: depth * 14, wide: true }, row({ key: `page ${channel}`, h: depth ? 28 : 32, pl: 8, pr: 4, radius: 8, wide: true, group: true, hover: "hover", role: "button", label: name, ...(isOpen && { fill: "selected" }), ...ring(`page ${channel}`), do: ["center", "follow", `page ${channel}`], alt: ["center", "inside", channel] },
      text(channel === pages[0].channel ? name : title, { size: depth ? 13.5 : 14, cut: true, grow: 1, basis: 0, shrink: true, color: isOpen ? "text" : "quiet", lit: "text", weight: isOpen ? 500 : 400 }),
      row({ hovered: true }, act("more", "What to do with this page", ["center", "inside", channel], { key: `more of ${channel}` }))));
  };
  const small = (title) => text(title, { size: 12, weight: 600, color: "quiet" });
  const heading = ({ title, depth }, i) => row({ pl: depth * 14, wide: true }, row({ key: `to heading ${i}`, h: 28, px: 8, radius: 8, wide: true, group: true, hover: "hover", role: "button", label: title, ...ring(`heading ${i}`), do: ["center", "follow", `heading ${i}`] }, text(title, { size: 13.5, cut: true, grow: 1, basis: 0, shrink: true, color: "quiet", lit: "text" })));
  const linked = (list) => ({ title, text: about }, i) => row({ key: `row ${list} ${i}`, gap: 10, py: 3, radius: 4, wide: true, group: true, role: "button", label: title, ...ring(`row ${list} ${i}`), do: ["center", "follow", `row ${list} ${i}`] },
    text(title, { size: 13, cut: true, shrink: true, ...(about && { maxw: 150 }) }), about && text(about, { size: 13, color: "quiet", cut: true, grow: 1, basis: 0, shrink: true }));
  const work = app.work(state.channel);
  const tasks = page?.tasks ?? [];
  const form = page && edits.isOn(page.text) ? edits.pageForm() : undefined;
  const top = here && row({ gap: 12, wide: true }, text(here.title, { size: 28, line: 33.6, weight: 600, track: -0.022, wrap: true, grow: 1, basis: 0, shrink: true, role: "heading" }), page && row({ minw: 122, end: true }, form?.buttons ?? button("Edit", ["center", "write"], "", { small: true }))); // as wide as Cancel and Save, so the title keeps its lines
  const words = page && textNodes({ ...app, chosen, pages }, page, { form, chosen });
  const below = [
    (!form || view.failed) && said(view, page && !view.failed ? { size: 15, line: 24 } : { pt: 11.5 }),
    tasks.length > 0 && col({ pt: 4, wide: true }, linesOf(app, tasks, tasks.find(({ id }) => `task ${id}` === chosen)?.id)),
    work && row({ gap: 8, pt: 12, role: "status" }, dot("good", { pulse: true, w: 8, h: 8 }), text(`${work.bot} is working on this page`, { color: "quiet" })),
    page?.lists.length > 0 && col({ pt: 32, wide: true }, col({ h: 1, wide: true, fill: "line" }), row({ middle: false, flow: true, gap: 24, pt: 14, wide: true }, page.lists.map(({ title, rows }, list) => col({ grow: 1, basis: 260, shrink: true }, col({ pb: 6 }, small(title)), rows.map(linked(list)))))),
  ];
  const key = `page of ${here?.channel}`;
  // While it is written only the text scrolls, so its title and what comes late are always seen. What is below has the room that is left.
  const center = form ? col({ grow: 1, basis: 0, tall: true, pt: 28, pb: 8 }, row({ px: 8, wide: true }, top), col({ key, scroll: "y", shrink: true, wide: true, px: 8, pb: 8 }, words), col({ px: 8, wide: true }, form.late), col({ key: "below the text", scroll: "y", grow: 1, basis: 0, wide: true, px: 8 }, below))
    : col({ key, scroll: "y", grow: 1, basis: 0, tall: true, px: 8, pt: 28, pb: 40 }, here && col({ wide: true, together: true }, top, words, below));
  return row({ key: "pages", middle: false, grow: 1, basis: 0, wide: true, center: true, px: 12 }, row({ middle: false, grow: 1, maxw: 916, pl: 8, tall: true, gap: 36 },
    col({ w: 190, tall: true, scroll: "y", key: "page names", pt: 28, role: "navigation", label: "Pages" },
      row({ pb: 10, wide: true }, row({ key: "find", h: 32, pl: 10, pr: 9, gap: 8, radius: 8, wide: true, fill: "raised", border: "line", edge: "strong", shadow: LOW, role: "button", label: "Search the pages…", do: ["center", "follow", "search"], ...ring("search") },
        icon("search", { size: 15 }), text("Search the pages…", { size: 13.5, color: "quiet", cut: true, grow: 1, basis: 0, shrink: true }), text("/", { size: 13.5, color: "faint" }))),
      row({ h: 28, pl: 8, pr: 4, wide: true, between: true }, small("Pages"), iconButton("plus", "New page", ["center", "follow", "new"], { key: "new page", size: 15, ...ring("new") })), pages.map((one) => [line(one), naming?.inside === one.channel && field(one.depth + 1)]), naming && !naming.renames && !naming.inside && field(0),
      page?.outline.length > 0 && col({ pt: 20 }, row({ h: 30, pl: 8 }, small("On this page"))), page?.outline.map(heading)),
    center));
}
