/** The fields over everything that say what fits below: the one that goes to a place or creates it, and the one that finds a key. */
import { FLOATING, away, choiceNode, col, dialog, icon, row, text } from "./elements.js";
import { signs } from "./keys.js";

const findField = ({ start }, hint, props) => ({ t: "field", key: "find", value: start, picked: !/[@#/]$/.test(start), color: "text", line: 17, pt: 1, grow: 1, basis: 0, hint, label: hint, submit: ["found"], keys: { up: ["step", -1], down: ["step", 1], tab: ["step", 1], escape: ["leave"] }, ...props });
const seekRow = (seeking, hint) => row({ h: 43, px: 14, pb: 1, gap: 9, wide: true, sides: [0, 0, 1, 0] }, icon("search", { size: 15 }), findField(seeking, hint));

const groupNode = ({ title }) => text(title, { size: 12.5, weight: 600, color: "quiet", px: 9, pt: 10, pb: 4, role: "heading" });

const MISSING = "#f7e9e9|#302421"; // `bad` over `back`, a tenth of it, because what is below cannot be seen
const BOX = { pad: 1, radius: 12, fill: "raised", border: "line", shadow: FLOATING };

/**
 * @param {any} app
 * @param {{ items: any[], chosen: number }} drawer
 * @param {{ start: string, stays?: boolean, missing?: boolean, heading?: string }} seeking
 * @param {string} from the key of what it opens next to
 * @param {string} [notice] what went wrong
 */
export function finderTree(app, { items, chosen }, seeking, from, notice) {
  const { stays, missing, heading } = seeking;
  const isWide = !stays && from === "search";
  const hint = "Search or create…";
  const problem = notice && text(notice, { color: "bad", size: 13, px: 14, pt: 8, pb: stays ? 8 : 0, wrap: true, role: "status" });
  const list = col({ key: "found", scroll: "y", maxh: isWide ? 460 : 320, shrink: true, pad: 5, wide: true, role: "list" }, items.length ? items.map((item, i) => item.header ? groupNode(item) : { ...choiceNode(app, item, i, i === chosen), hover: undefined, near: ["near", i] }) : text("Nothing has that name", { color: "quiet", px: 9, py: 5 }));
  const finder = (side, gap, props, ...inside) => [away(from, ["leave"]), col({ key: "finder", over: { key: from, side, align: isWide ? "end" : "start", gap }, enter: "menu", role: "dialog", label: "Search or create", ...props }, inside)];
  if (stays) return finder("bottom", -24, { w: 230, gap: 6 }, // its field is where the place was
    row({}, col({ radius: 6, ...(missing && { glow: "bad/18" }) }, row({ w: 150, h: 24, px: 6, gap: 4, radius: 6, border: missing ? "bad" : "focus", fill: missing ? MISSING : "raised" },
      findField(seeking, "#", { label: missing ? heading : hint, size: 13, ...(missing && { color: "bad" }) }), icon("chevron-down", { size: 13, ...(missing && { color: "bad" }) })))),
    problem && col({ ...BOX, wide: true }, problem), col({ ...BOX, wide: true, shrink: true }, list));
  return isWide ? finder("bottom", -32, { w: 520, ...BOX }, seekRow(seeking, hint), problem, list) // over what opened it
    : finder(from === "place" && app.state.channel !== null ? "top" : "bottom", 4, { w: 400, ...BOX }, seekRow(seeking, hint), problem, list);
}

/** A list to find something and do it, like all the keys. */
export function listTree({ items, chosen }, seeking) {
  const { heading, isKeys } = seeking;
  const what = ({ title, help }) => isKeys ? [text(help[0].toUpperCase() + help.slice(1), { cut: true, grow: 1, basis: 0, shrink: true }), text(signs(title), { size: 11.5, color: "quiet" })]
    : col({ py: 7, gap: 1, wide: true }, text(title), help && text(help, { size: 12.5, color: "quiet", cut: true, wide: true }));
  return dialog({ key: "finder", w: 420, pad: 1, pt: 17, label: heading }, ["leave"],
    text(heading, { size: 16, weight: 600, track: -0.01, px: 14, pb: 4, role: "heading" }),
    seekRow(seeking, seeking.hint),
    col({ key: "found", scroll: "y", maxh: 420, pad: 5, wide: true, role: "list" }, items.map((item, i) => item.header ? groupNode(item)
      : row({ key: `word ${i}`, ...(isKeys && { h: 32 }), px: 9, gap: 10, radius: 7, wide: true, role: "option", label: isKeys ? item.help : item.title, checked: i === chosen, near: ["near", i], ...(i === chosen && { fill: "hover" }), do: ["word", i] }, what(item)))));
}
