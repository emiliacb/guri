/** The fields over everything that say what fits below: the one that goes to a place or creates it, and the one that finds a key. */
import { FLOATING, choiceNode, col, icon, row, text } from "./elements.js";
import { signs } from "./keys.js";

const seekRow = ({ start }, hint) => row({ h: 43, px: 14, pb: 1, gap: 9, wide: true, sides: [0, 0, 1, 0] }, icon("search", { size: 15 }),
  { t: "field", key: "find", value: start, picked: !/[@#/]$/.test(start), color: "text", line: 17, pt: 1, grow: 1, basis: 0, hint, label: hint, submit: ["found"], keys: { up: ["step", -1], down: ["step", 1], tab: ["step", 1], escape: ["leave"] } });

/** @param {any} app @param {{ items: any[], chosen: number }} drawer @param {{ start: string }} seeking @param {string} from the key of what it opens next to @param {string} [notice] what went wrong */
export function finderTree(app, { items, chosen }, seeking, from, notice) {
  return col({ pin: [0, 0, 0, 0], modal: ["leave"] },
    col({ key: "finder", w: 400, pad: 1, radius: 12, fill: "raised", border: "line", shadow: FLOATING, over: { key: from, side: from === "place" ? "top" : "bottom", align: "start", gap: 4 }, enter: true, role: "dialog", label: "Go to or create" },
      seekRow(seeking, "A channel, a person or an agent"),
      notice && text(notice, { color: "bad", size: 13, px: 14, pt: 8, wrap: true, role: "status" }),
      col({ key: "found", scroll: "y", maxh: 320, pad: 5, wide: true, role: "list" }, items.length ? items.map((item, i) => choiceNode(app, item, i, i === chosen)) : text("Nothing has that name", { color: "quiet", px: 9, py: 5 }))));
}

/** All the keys, to find one and to do what it does. */
export function keysTree({ items, chosen }, seeking) {
  return col({ pin: [0, 0, 0, 0], middle: true, center: true, fill: "#00000052", modal: ["leave"] },
    col({ key: "finder", w: 420, pad: 1, pt: 17, radius: 14, fill: "raised", border: "line", shadow: [16, 50, 0.25, 0.25], enter: true, role: "dialog", label: "Keys" },
      text("Keys", { size: 16, weight: 600, track: -0.01, px: 14, pb: 4, role: "heading" }),
      seekRow(seeking, seeking.hint),
      col({ key: "found", scroll: "y", maxh: 420, pad: 5, wide: true, role: "list" }, items.map(({ title, help, header }, i) => header
        ? text(title, { size: 12.5, weight: 600, color: "quiet", px: 9, pt: 10, pb: 4, role: "heading" })
        : row({ key: `word ${i}`, h: 32, px: 9, gap: 10, radius: 7, wide: true, role: "option", label: help, checked: i === chosen, hover: "hover", ...(i === chosen && { fill: "hover" }), do: ["word", i] },
          text(help[0].toUpperCase() + help.slice(1), { cut: true, grow: 1, basis: 0, shrink: true }), text(signs(title), { size: 11.5, color: "quiet" }))))));
}
