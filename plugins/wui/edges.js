/** The edge of each sidebar and of the column of the center, which the mouse or the keys move. */
import { PIXELS, besideText, widthsOf } from "/ui.js";
import { element } from "./element.js";

const KEPT = "guri.widths"; // beside the one of the hidden sidebars
const STEP = 16; // pixels of a key
const STYLE = { left: "--left", right: "--right", column: "--wide" };

/**
 * @param {object} options
 * @param {HTMLElement} options.chat
 * @param {{ left: HTMLElement, right: HTMLElement, column: HTMLElement }} options.nodes where each edge goes
 * @param {(where: string) => void} options.take a sidebar that still slides stays where it is
 * @param {() => void} options.redraw
 */
export function createEdges({ chat, nodes, take, redraw }) {
  const asked = JSON.parse(localStorage.getItem(KEPT) ?? "{}");
  let seen = { left: false, right: false };
  let widths;
  const edges = {};

  function put() {
    widths = widthsOf(PIXELS, asked, innerWidth, seen);
    const room = innerWidth - (seen.left ? widths.left.now : 0) - (seen.right ? widths.right.now : 0);
    widths.column = besideText(PIXELS, asked, room).column;
    for (const [where, { now }] of Object.entries(widths)) chat.style.setProperty(STYLE[where], where === "column" && seen.column === undefined ? "" : `${now}px`);
    edges.column.hidden = !seen.column;
  }

  function ask(where, width) {
    const { least, most } = widths[where];
    asked[where] = width && Math.max(least, Math.min(width, most));
    put();
    redraw();
  }
  const save = () => localStorage.setItem(KEPT, JSON.stringify(asked));

  for (const [where, node] of Object.entries(nodes)) {
    const edge = edges[where] = element("div", "edge");
    const side = where === "right" ? -1 : 1; // to where it grows
    let from; // where the pointer took it, and how wide it was

    edge.addEventListener("pointerdown", ({ clientX: x, pointerId, button, isPrimary }) => {
      if (button || !isPrimary) return;
      take(where);
      edge.setPointerCapture(pointerId);
      from = { x, width: widths[where].now };
    });
    edge.addEventListener("pointermove", ({ clientX: x }) => { if (from && x !== from.x) ask(where, from.width + (x - from.x) * side); });
    edge.addEventListener("lostpointercapture", () => {
      from = undefined;
      save();
    });
    edge.addEventListener("dblclick", () => {
      ask(where);
      save();
    });
    node.append(edge);
  }

  return {
    /** @param {{ left: boolean, right: boolean, column?: boolean }} now the ones beside the conversation, and the column if what is open has one */
    follow(now) {
      seen = now;
      put();
    },
    widen(where, step) {
      if (!seen[where]) return;
      ask(where, widths[where].now + step * STEP);
      save();
    },
  };
}
