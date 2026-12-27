/** The right sidebar: what the agents do, and what they need from the person. */
import { PARTS, isOver, lasted, plainText } from "guri/ui";
import { FLOATING, ROW, SPACE, act, avatar, badge, col, dot, icon, iconButton, row, text } from "./elements.js";

const DRAWER = 300;

/** All the agents, or one. It is over the chats and over a board. */
export function agentTabs(app, tabs, isChosen, maxw, h = 46) {
  const small = h < 46;
  return row({ key: "agents", scroll: "x", drags: true, shrink: true, maxw, gap: small ? 7 : 2, role: "navigation", label: "Agents" }, tabs.map(({ title, path, current, news }) => row({
    key: `agent ${path ?? "all"}`, h, minw: h, radius: small ? 9 : 12, center: true, hover: current ? "selected" : "hover", role: "tab", label: path ?? "All the agents", help: `The work of ${path ?? "all the agents"}`, checked: Boolean(current), do: ["only", path ?? ""], ...(current && { fill: "selected", ring: isChosen }),
  }, path ? avatar(app, path, small ? h - 6 : 32) : text(title, { size: 13, weight: 500, color: current ? "text" : "quiet" }), news && badge(5, 5, { key: `needs ${path}`, label: `${path} needs you`, role: "status" }))));
}

/** The conversation with an agent, in one line. */
const talkRow = ({ id, title, text: said, unseen }, isCurrent, isChosen) => row({ key: "talk", h: 41, pb: 1, px: 18, gap: 8, wide: true, fill: "raised", sides: [0, 0, 1, 0], role: "button", label: `${title}: ${said}`, help: [title, said].filter(Boolean).join(" · "), do: ["row", id, "right"], alt: ["options", id, undefined, "right"], hover: isCurrent ? "selected" : "glance", ...(isCurrent && { fill: "selected" }), ...(isChosen && { ring: true }) },
  text(title, { size: 14, weight: 500, cut: true, maxw: 120 }), text(said, { size: 12.5, color: "quiet", cut: true, grow: 1, basis: 0, shrink: true }), unseen > 0 && dot("accent", { label: "Something new", role: "status" }));

function jobRow(app, { id, title, text: said, part, news, agent, progress }, isCurrent, isChosen) {
  const about = plainText(said);
  const live = part === "working";
  return row({ key: `work ${id}`, ...(!["todo", "waiting", "done", "archived"].includes(part) && { enter: "line" }), px: 8, py: 6, minh: 48, gap: 10, radius: 8, wide: true, group: true, role: "button", label: `${title}: ${about}`, help: [title, about].filter(Boolean).join(" · "), ...(isCurrent && { fill: "selected" }), ...(isChosen && { ring: true }), do: ["row", id, "right"], alt: ["options", id, undefined, "right"] },
    agent ? avatar(app, agent, 20, isOver(progress) && { opacity: 0.55 }) : col({ w: 20, center: true }, icon("hash", { size: 15 })),
    col({ grow: 1, basis: 0, shrink: true },
      text(title, { size: 14, line: 19, weight: 500, cut: true, ...(isOver(progress) && { color: "quiet" }) }),
      about && text(about, { size: 12.5, line: 17, color: "quiet", ...(news ? { wrap: true, lines: 2 } : { cut: true }) })),
    live && col({ tall: true, pt: 1, unhovered: true }, text(lasted(Date.now() - progress.since), { size: 12, tabular: true, color: "quiet" })),
    news && row({ unhovered: true }, dot("accent", { key: `yours ${id}` })),
    row({ pin: [0, 4, 0, null], hovered: true }, live && act("stop", `Stop ${agent}`, ["halt", id], { size: 14, help: "Stop it", key: `stop ${id}` }), act("more", "What to do with it", ["options", id, `more ${id}`, "right"], { key: `more ${id}`, helpkeys: ["⌃O"] })));
}

/** @param {any} app @param {any} list what navigation.sidebar() says @param {number} width @param {boolean} [over] whether it is over the conversation, with a way to close it @param {boolean} [moves] whether it is the same list as before */
export function rightTree(app, { tabs, rows, note, current, chosen, onBar }, width, over, moves) {
  const draw = (item) => jobRow(app, item, rows.indexOf(item) === current, rows.indexOf(item) === chosen);
  const head = (words) => row({ key: `part ${words}`, enter: "line", h: ROW, px: 8 }, text(words, { size: 12, weight: 600, color: "quiet" }));
  const partOf = (part) => {
    const found = rows.filter((one) => one.part === part);
    return found.length ? [rows.indexOf(found[0]) > (talk ? 1 : 0) && col({ h: 10 }), head(PARTS[part]), found.map(draw)] : [];
  };
  const talk = rows.find(({ part }) => part === "chat");
  const folds = rows.filter(({ header }) => header);
  return col({ moves, w: over ? DRAWER : width, tall: true, pl: 1, fill: "side", sides: [0, 0, 0, 1], ...(over && { shadow: FLOATING }), role: "complementary", label: "What the agents do" },
    over && row({ h: 52, pr: 10, wide: true, end: true }, iconButton("panel-right", "Hide the right sidebar", ["side", "right"])),
    row({ h: 52, py: 7, px: 7, wide: true, drag: true, sides: [0, 0, 1, 0] }, agentTabs(app, tabs, onBar, undefined, 37)),
    talk && talkRow(talk, rows.indexOf(talk) === current, rows.indexOf(talk) === chosen),
    col({ key: "work list", gap: SPACE, scroll: "y", grow: 1, basis: 0, px: 10, pt: 8, pb: 10, wide: true },
      note && text(note, { key: "nothing", enter: "line", size: 13, color: "quiet", px: 8, py: 6 }),
      ["needs", "working", "stopped", "goals"].map(partOf)),
    folds.length > 0 && col({ key: "folded", gap: SPACE, enter: "line", scroll: "y", wide: true, px: 10, pt: 7, pb: 8, maxh: 300 }, folds.map((fold) => [
      row({ key: `work ${fold.part}`, h: ROW, px: 8, gap: 4, radius: 8, wide: true, group: true, role: "button", label: `${fold.title}, ${fold.count}`, expanded: !fold.folded, ...(rows.indexOf(fold) === chosen && { ring: true }), do: ["row", fold.id, "right"] },
        icon("chevron-down", { size: 13, lit: "text", turn: fold.folded ? -90 : 0 }), text(fold.title, { size: 12, weight: 600, color: "quiet", lit: "text" }), fold.folded && text(fold.count, { size: 10, weight: 500, tabular: true, color: "quiet", lit: "text", pl: 4 })),
      rows.filter((one) => one.part === fold.part && !one.header).map(draw)])));
}
