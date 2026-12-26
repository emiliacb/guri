/** The fields over everything that say what fits below: the one that goes to a place or creates it, and the one that finds a key. */
import { FLOATING, away, choiceNode, col, dialog, icon, row, text } from "./elements.js";
import { signs } from "./keys.js";
import { HOME, underTop } from "./recent.js";

const findField = ({ start }, hint, props) => ({ t: "field", key: "find", value: start, picked: !/[@#/]$/.test(start), color: "text", line: 17, pt: 1, grow: 1, basis: 0, hint, label: hint, submit: ["found"], keys: { up: ["step", -1], down: ["step", 1], tab: ["step", 1], escape: ["leave"] }, ...props });
const seekRow = (seeking, hint) => row({ h: 43, px: 14, pb: 1, gap: 9, wide: true, sides: [0, 0, 1, 0] }, icon("search", { size: 15 }), findField(seeking, hint));

const MISSING = "#f7e9e9|#302421"; // `bad` over `back`, a tenth of it, because what is below cannot be seen
const BOX = { pad: 1, radius: 12, fill: "raised", border: "line", shadow: FLOATING };

/**
 * @param {any} app
 * @param {{ items: any[], chosen: number }} drawer
 * @param {{ start: string, stays?: boolean, missing?: boolean, heading?: string, hint: string }} seeking
 * @param {string} from the key of what it opens next to
 * @param {string} [notice] what went wrong
 * @param {number[]} [sides] how wide the sidebars at the left and at the right are
 */
export function finderTree(app, { items, chosen }, seeking, from, notice, [left, right] = [0, 0]) {
  const { stays, missing } = seeking;
  const problem = notice && text(notice, { color: "bad", size: 13, px: 14, pt: 8, pb: missing ? 8 : 0, wrap: true, role: "status" });
  const list = col({ key: "found", scroll: "y", maxh: 320, shrink: true, pad: 5, wide: true, role: "list" }, items.length ? items.map((item, i) => ({ ...choiceNode(app, item, i, i === chosen), hover: undefined, near: ["near", i] })) : text("Nothing has that name", { color: "quiet", px: 9, py: 5 }));
  const how = { key: "finder", w: 400, shrink: true, enter: "menu", role: "dialog", label: "Go to or create" };
  const finder = (props) => col({ ...how, ...BOX, ...props }, seekRow(seeking, "A channel, a person or an agent"), problem, list);
  if (!stays) return [away(from, ["leave"]), finder({ over: { key: from, side: from === "place" ? "top" : "bottom", align: "start", gap: 4 } })];
  // Next to the place it would go below where it does not fit, over what is written. Here it only has what there is above.
  return [col({ pin: [0, 0, 0, 0], rest: ["leave"] }), col({ pin: [0, right, 0, left] }, col({ h: 52 }), underTop(col({ maxw: HOME, wide: true, tall: true }, col({ pin: [-44, null, missing ? -30 : -2, -4], end: true },
    missing ? col({ ...how, gap: 6 }, col({ ...BOX, wide: true, shrink: true }, list), problem && col({ ...BOX, wide: true }, problem),
      row({}, col({ radius: 6, glow: "bad/18" }, row({ w: 220, h: 24, px: 6, radius: 6, border: "bad", fill: MISSING }, findField(seeking, seeking.hint, { label: seeking.heading, size: 13, color: "bad" })))))
      : finder()))))];
}

/** A list to find something and do it, like all the keys. */
export function listTree({ items, chosen }, seeking) {
  const { heading, isKeys } = seeking;
  const what = ({ title, help }) => isKeys ? [text(help[0].toUpperCase() + help.slice(1), { cut: true, grow: 1, basis: 0, shrink: true }), text(signs(title), { size: 11.5, color: "quiet" })]
    : col({ py: 7, gap: 1, wide: true }, text(title), help && text(help, { size: 12.5, color: "quiet", cut: true, wide: true }));
  return dialog({ key: "finder", w: 420, pad: 1, pt: 17, label: heading }, ["leave"],
    text(heading, { size: 16, weight: 600, track: -0.01, px: 14, pb: 4, role: "heading" }),
    seekRow(seeking, seeking.hint),
    col({ key: "found", scroll: "y", maxh: 420, pad: 5, wide: true, role: "list" }, items.map((item, i) => item.header
      ? text(item.title, { size: 12.5, weight: 600, color: "quiet", px: 9, pt: 10, pb: 4, role: "heading" })
      : row({ key: `word ${i}`, ...(isKeys && { h: 32 }), px: 9, gap: 10, radius: 7, wide: true, role: "option", label: isKeys ? item.help : item.title, checked: i === chosen, near: ["near", i], ...(i === chosen && { fill: "hover" }), do: ["word", i] }, what(item)))));
}
