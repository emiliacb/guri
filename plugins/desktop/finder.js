/** The fields over everything that say what fits below: the one that goes to a place or creates it, and the one that finds a key. */
import { FLOATING, away, choiceNode, col, dialog, icon, row, text } from "./elements.js";
import { signs } from "./keys.js";

const seekRow = ({ start }, hint) => row({ h: 43, px: 14, pb: 1, gap: 9, wide: true, sides: [0, 0, 1, 0] }, icon("search", { size: 15 }),
  { t: "field", key: "find", value: start, picked: !/[@#/]$/.test(start), color: "text", line: 17, pt: 1, grow: 1, basis: 0, hint, label: hint, submit: ["found"], keys: { up: ["step", -1], down: ["step", 1], tab: ["step", 1], escape: ["leave"] } });

/** @param {any} app @param {{ items: any[], chosen: number }} drawer @param {{ start: string }} seeking @param {string} from the key of what it opens next to @param {string} [notice] what went wrong */
export function finderTree(app, { items, chosen }, seeking, from, notice) {
  const isOver = from === "search"; // its field goes where the button is, and what is written does not move
  const seek = seekRow(seeking, "A channel, a person or an agent");
  const parts = [
    isOver ? { ...seek, h: items.length ? 31 : 30, px: 9, pb: 0, gap: 8, ...(items.length ? { pt: 1, sides: [1, 0, 0, 0] } : { sides: undefined }) } : seek,
    notice && text(notice, { color: "bad", size: 13, px: 14, pt: 8, wrap: true, role: "status" }),
    (items.length || !isOver) && col({ key: "found", scroll: "y", maxh: isOver && notice ? 284 : 320, pad: 5, wide: true, role: "list" }, items.length ? items.map((item, i) => ({ ...choiceNode(app, item, i, i === chosen), hover: undefined, near: ["near", i] })) : text("Nothing has that name", { color: "quiet", px: 9, py: 5 })),
  ];
  return [away(from, ["leave"]),
    col({ key: "finder", w: 400, pad: 1, radius: !isOver ? 12 : items.length ? [12, 12, 8, 8] : 8, fill: "raised", border: "line", shadow: FLOATING, over: { key: from, side: isOver || from === "place" ? "top" : "bottom", align: "start", gap: isOver ? -32 : 4 }, enter: "menu", role: "dialog", label: "Go to or create" },
      isOver ? parts.reverse() : parts)];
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
