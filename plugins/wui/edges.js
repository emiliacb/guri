/** The edge of each sidebar, which the mouse or the keys move. */
import { PIXELS, framed, widthsOf } from "/ui.js";
import { element } from "./element.js";

const KEPT = "guri.widths"; // beside the one of the hidden sidebars
const STEP = 16; // pixels of a key

/**
 * @param {object} options
 * @param {HTMLElement} options.chat
 * @param {{ left: HTMLElement, right: HTMLElement }} options.nodes
 * @param {(where: string) => void} options.take a sidebar that still slides stays where it is
 * @param {() => void} options.redraw
 */
export function createEdges({ chat, nodes, take, redraw }) {
  const asked = JSON.parse(localStorage.getItem(KEPT) ?? "{}");
  let seen = { left: false, right: false };
  let widths;

  function put() {
    widths = widthsOf(PIXELS, asked, framed(innerWidth, seen), seen);
    for (const [where, { now }] of Object.entries(widths)) chat.style.setProperty(`--${where}`, `${now}px`);
  }

  function ask(where, width) {
    const { least, most } = widths[where];
    asked[where] = width && Math.max(least, Math.min(width, most));
    put();
    redraw();
  }
  const save = () => localStorage.setItem(KEPT, JSON.stringify(asked));

  for (const [where, node] of Object.entries(nodes)) {
    const edge = element("div", "edge");
    const side = where === "left" ? 1 : -1; // to where it grows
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
    /** @param {{ left: boolean, right: boolean }} now the ones beside the conversation */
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
