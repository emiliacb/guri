/** Pages that people and agents write together: the names at the left, and the one that is open. */
import { when } from "guri/ui";
import { act, around, button, col, dot, iconButton, quietLink, row, text } from "./elements.js";
import { markdownNodes } from "./markdown.js";
import { smallField } from "./naming.js";
import { linesOf } from "./tasks.js";
import { said } from "./views.js";

/** What the page says, or the field where it is written again in its place. */
function textNodes(app, { text: message, body, changed }, { edits, chosen }) {
  const about = changed && `${body.edited ? "Changed" : "Written"} by ${changed.by}, ${when(changed.at)}`;
  return col({ key: "part text", wide: true, chosen: chosen === "text" }, chosen === "text" && around(4, 8),
    about && row({ pt: 1.5, pb: 16 }, body.edited ? quietLink(about, ["center", "follow", "text", "h"], 12.5, { key: "page changes", help: "What it said before" }) : text(about, { size: 12.5, color: "quiet" })),
    edits.formOf(message, { least: 12, most: 24 }) ?? (body.text && col({ wide: true, gap: 8 }, markdownNodes(app, message.content, `part ${message.id}`))));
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
  const work = app.work(state.channel);
  const tasks = page?.tasks ?? [];
  return row({ key: "pages", middle: false, grow: 1, basis: 0, wide: true, center: true, px: 12 }, row({ middle: false, grow: 1, maxw: 916, pl: 8, tall: true, gap: 36 },
    col({ w: 190, tall: true, scroll: "y", key: "page names", pt: 28, role: "navigation", label: "Pages" },
      row({ h: 28, pl: 8, pr: 4, wide: true, between: true }, text("Pages", { size: 12, weight: 600, color: "quiet" }), iconButton("plus", "New page", ["center", "follow", "new"], { key: "new page", size: 15, ...ring("new") })), pages.map((one) => [line(one), naming?.inside === one.channel && field(one.depth + 1)]), naming && !naming.renames && !naming.inside && field(0)),
    col({ key: `page of ${here?.channel}`, scroll: "y", grow: 1, basis: 0, tall: true, px: 8, pt: 28, pb: 40 }, here && col({ wide: true, together: true },
      row({ gap: 12, wide: true }, text(here.title, { size: 28, line: 33.6, weight: 600, track: -0.022, wrap: true, grow: 1, basis: 0, shrink: true, role: "heading" }), page && !edits.isOn(page.text) && row({ gap: 6 },
        app.agents().some(({ model }) => model) && button("Ask an agent", ["center", "follow", "text", "a"], "", { small: true }), button(page.body.text ? "Edit" : "Write the page", ["center", "write"], "", { small: true }))),
      page && textNodes({ ...app, chosen, pages }, page, { edits, chosen }),
      tasks.length > 0 && col({ pt: 4, wide: true }, linesOf(app, tasks, tasks.find(({ id }) => `task ${id}` === chosen)?.id)),
      work && row({ gap: 8, pt: 12, role: "status" }, dot("good", { pulse: true, w: 8, h: 8 }), text(`${work.bot} is working on this page`, { color: "quiet" })),
      said(view, { pt: 11 })))));
}
