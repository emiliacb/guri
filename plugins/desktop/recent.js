/** The screen where no conversation is open: the field in the middle, and the last conversations below it. */
import { avatar, col, icon, row, text } from "./elements.js";

export const HOME = 600; // how wide it is
const LINE = { size: 13, line: 20, color: "quiet" };

const talkNode = (app, { id, name, text: words, when }, isPicked) => row({ key: `talk ${id}`, middle: false, wide: true, gap: 10, px: 12, py: 7, radius: 8, hover: "hover", ring: isPicked, ...(isPicked && { fill: "hover" }), role: "button", label: `${name}: ${words}`, do: ["go", id] },
  row({ w: 20, h: 20, center: true }, name.startsWith("@") ? avatar(app, name) : icon("hash", { size: 15 })),
  col({ grow: 1, basis: 0, shrink: true }, row({ wide: true, gap: 10 }, text(name.slice(1), { size: 14, line: 20, weight: 500, cut: true, grow: 1, basis: 0, shrink: true }), text(when, LINE)),
    col({ h: 20, wide: true }, text(words, { ...LINE, cut: true, wide: true }))));

/** How far the field is from the top, the same with much and with little below it. */
export const underTop = (above, ...below) => [col({ grow: 1, basis: 0, maxh: 170, minh: 0, wide: true, middle: true, px: 20 }, above), col({ grow: 4, basis: 0, minh: 0, wide: true }, below)];

/** @param {any} app @param {any[]} groups what recent() of the navigation gives @param {number} [picked] the one that the arrows chose*/
export const recentTree = (app, groups, picked) => col({ key: "recent", scroll: "y", grow: 1, basis: 0, wide: true, middle: true, px: 20, pt: 4, pb: 18 },
  row({ maxw: HOME, wide: true, gap: 28, middle: false }, groups.map(({ title, rows }) => col({ grow: 1, basis: 0, shrink: true },
    rows.length > 0 && [text(title, { size: 12.5, line: 18.75, weight: 600, color: "quiet", px: 12, pb: 6 }), rows.map((one) => talkNode(app, one, one.id === picked))]))));
