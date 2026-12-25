/** Pages that people and agents write together: the names at the left, and the one that is open, by its parts. */
import { canEdit, when } from "guri/ui";
import { act, around, avatar, col, dot, iconButton, row, text } from "./elements.js";
import { markdownNodes } from "./markdown.js";
import { smallField } from "./naming.js";
import { linesOf } from "./tasks.js";
import { said } from "./views.js";

function partNode(app, message, edits) {
  const { id, author, at, content } = message;
  return col({ key: `part ${id}`, wide: true, group: true }, edits.formOf(message) ?? [
    app.chosen === `message ${id}` && around(8, 16),
    col({ wide: true, gap: 8 }, markdownNodes(app, content.text, `part ${id}`)),
    row({ gap: 8, h: 30, hovered: true }, avatar(app, author, 16), text(`${author}, ${when(at)}`, { size: 12.5, color: "quiet" }), edits.linkOf(message, 12.5),
      canEdit(message) && row({ key: `Edit ${id}`, radius: 4, group: true, role: "button", label: "Edit", do: ["edit", "start", id] }, text("Edit", { size: 12.5, color: "quiet", lit: "text" })))]);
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
  const line = ({ name, title, link, channel, depth }) => {
    const isOpen = channel === here.channel;
    return naming?.renames === channel ? field(depth) : row({ pl: depth * 14, wide: true }, row({ key: `page ${channel}`, h: depth ? 28 : 32, pl: 8, pr: 4, radius: 8, wide: true, group: true, hover: "hover", role: "button", label: name, ...(isOpen && { fill: "selected" }), ...ring(`page ${channel}`), do: ["center", "follow", `page ${channel}`], alt: ["center", "inside", channel] },
      text(depth || link !== "wiki" ? title : "Home", { size: depth ? 13.5 : 14, cut: true, grow: 1, basis: 0, shrink: true, color: isOpen ? "text" : "quiet", weight: isOpen ? 500 : 400 }),
      row({ hovered: true }, act("more", "What to do with this page", ["center", "inside", channel], { key: `more of ${channel}` }))));
  };
  const work = app.work(state.channel);
  const tasks = page?.tasks ?? [];
  return row({ key: "pages", middle: false, grow: 1, basis: 0, wide: true, center: true, px: 20 }, row({ middle: false, grow: 1, maxw: 900, tall: true, gap: 44 },
    col({ w: 190, tall: true, scroll: "y", key: "page names", pt: 28, role: "navigation", label: "Pages" },
      row({ h: 28, pl: 8, pr: 4, wide: true, between: true }, row({ gap: 8 }, text("Pages", { size: 12, weight: 600, color: "quiet" }), text("⌃X", { size: 11.5, color: "quiet", keyed: true })), iconButton("plus", "New page", ["center", "follow", "new"], { key: "new page", size: 15, ...ring("new") })), pages.map((one) => [line(one), naming?.inside === one.channel && field(one.depth + 1)]), naming && !naming.renames && !naming.inside && field(0)),
    col({ key: `page of ${here?.channel}`, scroll: "y", grow: 1, basis: 0, tall: true, pt: 28, pb: 40 }, here && col({ wide: true, together: true },
      text(here.title, { size: 28, line: 33.6, weight: 600, track: -0.022, pb: 14, role: "heading" }),
      col({ gap: 6, wide: true }, page?.parts.map((part) => partNode({ ...app, chosen, pages }, part, edits))),
      tasks.length > 0 && col({ pt: 4, wide: true }, linesOf(app, tasks, tasks.find(({ id }) => `task ${id}` === chosen)?.id)),
      work && row({ gap: 8, pt: 12, role: "status" }, dot("good", { pulse: true, w: 8, h: 8 }), text(`${work.bot} is working on this page`, { color: "quiet" })),
      said(view)))));
}
