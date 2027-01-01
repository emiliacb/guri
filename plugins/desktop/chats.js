/** The chats that were asked for in a page, and the channels that were opened in a conversation. */
import { isFor, lineOf, plainText } from "guri/ui";
import { CORNER, arrow, avatar, callsMark, col, icon, row, text } from "./elements.js";

const HIGH = 34;

const nameOf = ({ name }) => name.split("/").at(-1);

/** One chat: whose it is, and what it needs or does. */
function chatRow(app, { id, progress, ...place }, isPicked) {
  const says = plainText(lineOf(progress, app.now(), progress.state === "working" ? "Working now" : undefined));
  return row({ key: `chat ${id}`, h: HIGH, px: 8, gap: 9, radius: CORNER.medium, wide: true, hover: "hover", role: "button", label: `${nameOf(place)}: ${says}`, do: ["go", id], ...(isPicked && { ring: true }) },
    avatar(app, progress.agent, 18), text(nameOf(place), { weight: 500, cut: true, maxw: 232 }),
    row({ grow: 1, basis: 0, shrink: true, end: true }, text(says, { size: 13, cut: true, shrink: true, color: isFor(progress, app.me()?.name) ? "told" : "quiet" })));
}

/** One line for each chat. They are 8 px at the left, so what is in them starts where the text does. */
export const linesOf = (app, places, picked) => col({ wide: true, maxw: 472, h: places.length * HIGH }, col({ pin: [0, 0, null, -8] }, places.map((place) => chatRow(app, place, place.id === picked))));

/** What withOpened() gives of a message: its line, or one of its rows. Its hover is 8 px around what it says. */
function openedNode({ id, channel, title, rest, text: says, asks, waits, open, depth = 0, label }, isPicked) {
  const goes = channel !== undefined;
  const go = col({ key: id, minh: 32, px: 8, py: 4, radius: CORNER.medium, shrink: true, fill: asks ? "waits" : "lying", hover: "hover", role: "button", label, do: ["opened", id, ...(goes ? [channel] : [])], ...(!goes && { expanded: open }), ...(says !== undefined && { grow: 1, basis: 0 }), ...(isPicked && { ring: true }) },
    row({ gap: 7, wide: true, ...(!asks && { minh: 24 }) }, text(title, { size: 14, weight: 500, color: "read", cut: true, shrink: true }), rest && text(rest, { size: 14, color: "quiet" }), waits && callsMark(), goes ? icon("chevron-right", { size: 14, color: "read" }) : arrow(open, { size: 14, color: "read" }),
      says && !asks && row({ grow: 1, end: true, pl: 5 }, text(says, { size: 13, color: "quiet" }))),
    asks && text(says, { size: 13, color: "told", wrap: true }));
  return row({ wide: true, maxw: 600, pl: 20 * depth }, go, goes && open !== undefined && row({ key: `turn ${id}`, w: 28, h: 28, radius: CORNER.small, center: true, hover: "hover", role: "button", label: "What it opened", expanded: open, do: ["turn", id] }, arrow(open, { size: 14 })));
}

export const openedNodes = (all, picked) => all.map((one) => openedNode(one, one.id === picked));
