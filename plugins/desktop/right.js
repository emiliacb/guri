/** The right sidebar: what the agents do, and what they need from the person. */
import { PARTS, isOver, lasted, plainText } from "guri/ui";
import { FLOATING, act, avatar, badge, col, dot, icon, iconButton, row, text } from "./elements.js";

const DRAWER = 300;

/** All the agents, or one. It is over the tasks and over a board. */
export function agentTabs(app, tabs, isChosen, maxw) {
  return row({ key: "agents", scroll: "x", drags: true, shrink: true, maxw, gap: 2, role: "navigation", label: "Agents" }, tabs.map(({ title, path, current, news }) => row({
    key: `agent ${path ?? "all"}`, h: 34, minw: 38, px: 7, radius: 9, center: true, hover: current ? "selected" : "hover", role: "tab", label: path ?? "All the agents", help: `The work of ${path ?? "all the agents"}`, checked: Boolean(current), do: ["only", path ?? ""], ...(current && { fill: "selected", ring: isChosen }),
  }, path ? avatar(app, path) : text(title, { size: 13, weight: 500, color: current ? "text" : "quiet" }), news && badge(6, 6, { key: `needs ${path}`, label: `${path} needs you`, role: "status" }))));
}

function taskRow(app, { id, title, text: said, part, news, agent, task }, isCurrent, isChosen) {
  const about = plainText(said);
  const live = part === "working";
  return row({ key: `work ${id}`, ...(part !== "archived" && { enter: "line" }), px: 8, py: 6, minh: 48, gap: 10, radius: 8, wide: true, group: true, role: "button", label: `${title}: ${about}`, help: [title, about].filter(Boolean).join(" · "), ...(isCurrent && { fill: "selected" }), ...(isChosen && { ring: true }), do: ["row", id, "right"], alt: ["options", id, undefined, "right"] },
    agent ? avatar(app, agent, 20, isOver(task) && { opacity: 0.55 }) : col({ w: 20, center: true }, icon("hash", { size: 15 })),
    col({ grow: 1, basis: 0, shrink: true },
      text(title, { size: 14, line: 18.9, weight: 500, cut: true, ...(isOver(task) && { color: "quiet" }) }),
      about && text(about, { size: 12.5, line: 16.875, color: "quiet", ...(news ? { wrap: true, lines: 2 } : { cut: true }) })),
    live && col({ tall: true, pt: 1, unhovered: true }, text(lasted(Date.now() - task.since), { size: 12, tabular: true, color: "quiet" })),
    news && row({ unhovered: true }, dot("accent", { key: `yours ${id}` })),
    row({ pin: [0, 4, 0, null], hovered: true }, live && act("stop", `Stop ${agent}`, ["halt", id], { size: 14, help: "Stop it", key: `stop ${id}` }), act("more", "What to do with it", ["options", id, `more ${id}`, "right"], { key: `more ${id}`, helpkeys: ["⌃O"] })));
}

/** @param {any} app @param {any} list what navigation.sidebar() says @param {number} width @param {boolean} [over] whether it is over the conversation, with a way to close it @param {boolean} [moves] whether it is the same list as before */
export function rightTree(app, { tabs, rows, current, chosen, onBar }, width, over, moves) {
  const draw = (item) => taskRow(app, item, rows.indexOf(item) === current, rows.indexOf(item) === chosen);
  const head = (words) => row({ key: `part ${words}`, enter: "line", h: 28, px: 8 }, text(words, { size: 12, weight: 600, color: "quiet" }));
  const partOf = (part) => {
    const found = rows.filter((one) => one.part === part);
    return found.length ? [col({ h: 14 }), head(PARTS[part]), found.map(draw)] : [];
  };
  const archived = rows.find(({ header }) => header);
  return col({ moves, w: over ? DRAWER : width, tall: true, pl: 1, fill: "side", sides: [0, 0, 0, 1], ...(over && { shadow: FLOATING }), role: "complementary", label: "What the agents do" },
    over && row({ h: 52, pr: 10, wide: true, end: true }, iconButton("panel-right", "Hide the right sidebar", ["side", "right"])),
    row({ ...(over ? { h: 41, pb: 7 } : { h: 50, pt: 9, pb: 7 }), px: 10, wide: true, drag: true, sides: [0, 0, 1, 0] }, agentTabs(app, tabs, onBar)),
    col({ key: "work list", scroll: "y", grow: 1, basis: 0, px: 10, pt: 8, pb: 10, wide: true },
      head(PARTS.needs), rows.filter((one) => one.part === "needs").map(draw),
      !rows.some((one) => one.part === "needs") && text("Nothing needs you.", { key: "nothing", enter: "line", size: 13, color: "quiet", px: 8, py: 6 }),
      partOf("working"), partOf("stopped"), partOf("todo"), partOf("waiting"), partOf("goals"), partOf("done")),
    archived && col({ key: "archived", enter: "line", wide: true, px: 10, pt: 7, pb: 8, maxh: 300, sides: [1, 0, 0, 0] },
      row({ key: "work archived", h: 28, px: 8, gap: 4, radius: 8, wide: true, group: true, role: "button", label: `Archived, ${archived.count}`, expanded: !archived.folded, ...(rows.indexOf(archived) === chosen && { ring: true }), do: ["row", archived.id, "right"] },
        icon("chevron-down", { size: 13, lit: "text", turn: archived.folded ? -90 : 0 }), text(PARTS.archived, { size: 12, weight: 600, color: "quiet", lit: "text" }), archived.folded && text(archived.count, { size: 10, weight: 500, tabular: true, color: "quiet", lit: "text", pl: 4 })),
      !archived.folded && col({ key: "archived list", scroll: "y", wide: true, shrink: true }, rows.filter((one) => one.part === "archived" && !one.header).map(draw))));
}
