/** The fields over everything that say what fits below: the one that goes to a place or creates it, and the one that finds a key. */
import { NOWHERE, marked, operatorText } from "guri/ui";
import { roomNode } from "./composer.js";
import { CORNER, FLOATING, away, choiceNode, col, dialog, icon, row, text } from "./elements.js";
import { signs } from "./keys.js";

const KEYS = { up: ["step", -1], down: ["step", 1], tab: ["complete"], escape: ["leave"] };
const findField = ({ start }, hint, props) => ({ t: "field", key: "find", value: start, picked: !/[@#/]$/.test(start), color: "text", line: 17, pt: 1, grow: 1, basis: 0, hint, label: hint, submit: ["found"], keys: KEYS, ...props });
/** An operator of the search that is complete, which a click takes away. */
const pieceNode = (piece, at) => row({ key: `piece ${at}`, h: 24, pl: 8, pr: 6, gap: 4, radius: CORNER.small, fill: "hover", hover: "selected", role: "button", label: `Remove ${operatorText(piece)}`, do: ["unpiece", at] }, text(operatorText(piece), { size: 13, cut: true, shrink: true }), icon("x", { size: 12 }));
/** With nothing written, Backspace takes away the last piece. */
const seekRow = (seeking, hint, written) => row({ h: 43, px: 14, pb: 1, gap: 9, wide: true, sides: [0, 0, 1, 0] }, icon("search", { size: 15 }), seeking.pieces?.map(pieceNode),
  findField(seeking, hint, seeking.pieces?.length && !written ? { keys: { ...KEYS, backspace: ["unpiece"] } } : {}));
/** A choice where the words that were looked for are seen. */
function foundNode(app, item, i, isChosen) {
  const node = choiceNode(app, item, i, isChosen);
  if (!item.marks?.length) return node;
  const mark = (said, written) => ({ ...written, s: undefined, runs: marked(said, item.marks).map(([s, isMarked]) => ({ s, ...(isMarked && { fill: "picked" }) })) });
  const [title, help] = node.in.slice(-2);
  return { ...node, in: [...node.in.slice(0, -2), mark(item.title, title), mark(item.help, help)] };
}

const groupNode = ({ title }) => text(title, { size: 12.5, weight: 600, color: "quiet", px: 9, pt: 10, pb: 4, role: "heading" });

const LINE = 19.5; // how tall the name in the bar is
const UPWARD = [CORNER.large, CORNER.large, 0, 0];
const BOX = { pad: 1, radius: CORNER.large, fill: "raised", border: "line", shadow: FLOATING };

/**
 * @param {any} app
 * @param {{ items: any[], chosen: number }} drawer
 * @param {{ start: string, over?: "place" | "host", missing?: boolean, heading?: string, hint?: string, about?: string }} seeking
 * @param {string} from the key of what it opens next to
 * @param {string} [notice] what went wrong
 * @param {string} written
 * @param {number} bar how wide the one over the field is
 */
export function finderTree(app, { items, chosen }, seeking, from, notice, written, bar) {
  const { over, missing, heading, about, list: isList } = seeking;
  const isWide = !over && from === "search";
  const hint = "Search…";
  const problem = notice && text(notice, { color: "bad", size: 13, px: 14, pt: 8, pb: over ? 8 : 0, wrap: true, role: "status" });
  const node = (item, i) => item.header ? groupNode(item) : { ...foundNode(app, item, i, i === chosen), hover: undefined, near: ["near", i] };
  /** The operators are a row of pieces over what is found, and not one more list after it. */
  const operator = ({ title, help }, i) => row({ key: `word ${i}`, h: 24, px: 8, radius: CORNER.small, fill: i === chosen ? "selected" : "hover", role: "option", label: title, help, checked: i === chosen, do: ["word", i], near: ["near", i] }, text(title, { size: 13 }));
  const operators = items.flatMap((item, i) => item.writes ? operator(item, i) : []);
  const list = col({ key: "found", scroll: "y", maxh: isWide ? 460 : 320, shrink: true, pad: 5, wide: true, role: "list" }, operators.length > 0 && row({ gap: 4, px: 9, pt: 4, pb: 4, wide: true }, operators),
    items.length ? items.flatMap((item, i) => item.writes || item.id === "filters" ? [] : node(item, i)) : text("Nothing has that name", { color: "quiet", px: 9, py: 5 }));
  const finder = (side, gap, props, ...inside) => [away(from, ["leave"]), col({ key: "finder", over: { key: from, side, align: isWide ? "end" : "start", gap, ...(over && { fit: true }) }, enter: "menu", role: "dialog", label: "Search", ...props }, inside)];
  // What is chosen over the field is written over its name in the bar, and what fits goes up from the line over it. It opens at once.
  if (over) return [finder("top", 4.5, { w: 280, px: 1, pt: 1, enter: undefined, radius: UPWARD, fill: "raised", shadow: [-10, 24, 0.14, 0.5, -12] }, col({ pin: [0, 0, 0, 0], radius: UPWARD, sides: [1, 1, 0, 1] }), about && text(about, { size: 12.5, color: "quiet", px: 14, pt: 9, pb: 3, wrap: true }), list, problem),
    col({ key: "writing", over: { key: `value of ${over}`, side: "top", align: "start", gap: -LINE, fit: true }, h: LINE }, roomNode(seeking, written, bar),
      findField(seeking, isList ? seeking.hint : NOWHERE, { line: 16, pt: (LINE - 16) / 2, grow: undefined, basis: undefined, pin: [0, -2, 0, 0], label: missing || isList ? heading : hint, size: 13, weight: written ? 500 : 400, ...(missing && { color: "bad" }) }))];
  return isWide ? finder("bottom", -32, { w: 520, pad: 1, enter: "search" }, col({ key: "box", pin: [0, 0, 0, 0], ...BOX, enter: "box" }), seekRow(seeking, hint, written), problem, list) // over what opened it
    : finder(from === "place" && app.state.channel !== null ? "top" : "bottom", 4, { w: 400, ...BOX }, seekRow(seeking, hint, written), problem, list);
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
      : row({ key: `word ${i}`, ...(isKeys && { h: 32 }), px: 9, gap: 10, radius: CORNER.small, wide: true, role: "option", label: isKeys ? item.help : item.title, checked: i === chosen, near: ["near", i], ...(i === chosen && { fill: "hover" }), do: ["word", i] }, what(item)))));
}
