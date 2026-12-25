/** The right sidebar: what the agents do, and what they need from the person. */
import { PARTS, lasted } from "guri/ui";
import { FLOATING, avatar, badge, col, dot, icon, iconButton, row, text } from "./elements.js";
import { plainText } from "./markdown.js";

export const RIGHT = 264;
const DRAWER = 300;

/** All the agents, or one. It is over the tasks and over a board. */
export function agentTabs(app, tabs) {
  return row({ gap: 2, role: "navigation", label: "Agents" }, tabs.map(({ title, path, current, news }) => row({
    key: `agent ${path ?? "all"}`, h: 34, minw: 38, px: 7, radius: 9, center: true, hover: "hover", role: "tab", label: path ?? "All the agents", help: path ? `Only what ${path} does` : "What all the agents do", checked: Boolean(current), do: ["only", path ?? ""], ...(current && { fill: "selected" }),
  }, path ? avatar(app, path) : text(title, { size: 13, weight: 500, color: current ? "text" : "quiet" }), news && badge(6, 6, { key: `needs ${path}`, label: `${path} needs you`, role: "status" }))));
}

function taskRow(app, { id, name, title, text: said, part, news, goal, task }, isCurrent, isChosen) {
  const about = plainText(said);
  const live = part === "working";
  return row({ key: `work ${id}`, px: 8, py: 6, minh: 48, gap: 10, radius: 8, wide: true, group: true, role: "button", label: `${title}: ${about}`, help: goal || name, hover: "hover", ...(isCurrent && { fill: "selected" }), ...(isChosen && { ring: true }), do: ["row", id, "right"], alt: ["options", id, undefined, "right"] },
    avatar(app, task.agent, 20, part === "done" && { opacity: 0.55 }),
    col({ grow: 1, basis: 0, shrink: true },
      text(title, { size: 14, line: 18.9, weight: 500, cut: true, ...(part === "done" && { color: "quiet" }) }),
      text(about, { size: 12.5, line: 16.875, color: "quiet", ...(news ? { wrap: true, lines: 2 } : { cut: true }) })),
    live && col({ tall: true, pt: 1, unhovered: true }, text(lasted(Date.now() - task.since), { size: 12, tabular: true, color: "quiet" })),
    live && row({ key: `stop ${id}`, pin: [12, 4, null, null], w: 24, h: 24, radius: 6, center: true, hovered: true, hover: "hover", role: "button", label: `Stop ${task.agent}`, help: "Stop it", do: ["halt", id] }, icon("stop", { size: 14 })),
    news && dot("accent", { key: `yours ${id}` }));
}

/** @param {any} app @param {any} list what navigation.sidebar() says @param {boolean} [over] whether it is over the conversation, with a way to close it */
export function rightTree(app, { tabs, rows, current, chosen, onBar }, over) {
  const draw = (item) => taskRow(app, item, rows.indexOf(item) === current, rows.indexOf(item) === chosen);
  const head = (words) => row({ h: 28, px: 8 }, text(words, { size: 12, weight: 600, color: "quiet" }));
  const partOf = (part) => {
    const found = rows.filter((one) => one.part === part);
    return found.length ? [col({ h: 14 }), head(PARTS[part]), found.map(draw)] : [];
  };
  const archived = rows.find(({ header }) => header);
  const isEmpty = !rows.length;
  return col({ w: over ? DRAWER : RIGHT, tall: true, pl: 1, fill: "side", sides: [0, 0, 0, 1], ...(over && { shadow: FLOATING }), role: "complementary", label: "What the agents do" },
    over && row({ h: 52, pr: 10, wide: true, end: true }, iconButton("panel-right", "Hide the right sidebar", ["side", "right"])),
    row({ ...(over ? { h: 41, pb: 7 } : { h: 50, pt: 9, pb: 7 }), px: 10, wide: true, drag: true, sides: [0, 0, 1, 0], ...(onBar && { ring: true }) }, agentTabs(app, tabs)),
    col({ key: "work list", scroll: "y", grow: 1, basis: 0, px: 10, pt: 8, pb: 10, wide: true },
      head(PARTS.needs), rows.filter((one) => one.part === "needs").map(draw),
      !rows.some((one) => one.part === "needs") && text("Nothing needs you.", { size: 13, color: "faint", px: 8 }),
      isEmpty && text("When you ask an agent for something, you follow it here, and it says here when it needs you.", { size: 13, color: "faint", px: 8, pt: 8, wrap: true }),
      partOf("working"), partOf("waiting")),
    archived && col({ key: "archived", wide: true, px: 10, pt: 7, pb: 8, maxh: 300, sides: [1, 0, 0, 0] },
      row({ key: "work archived", h: 28, px: 8, gap: 4, radius: 8, wide: true, hover: "hover", role: "button", label: `Archived, ${archived.count}`, help: "What is finished", expanded: !archived.folded, ...(rows.indexOf(archived) === chosen && { ring: true }), do: ["row", archived.id, "right"] },
        icon(archived.folded ? "chevron-right" : "chevron-down", { size: 13 }), text(PARTS.done, { size: 12, weight: 600, color: "quiet" }), archived.folded && text(archived.count, { size: 10, weight: 500, tabular: true, color: "quiet", pl: 4 })),
      !archived.folded && col({ key: "archived list", scroll: "y", wide: true, shrink: true }, rows.filter((one) => one.part === "done" && !one.header).map(draw))));
}
