/** The edge of each sidebar, which the mouse or the arrows move. */
import { PIXELS, widthsOf } from "/ui.js";
import { element } from "./element.js";

const KEPT = "guri.widths"; // beside the one of the hidden sidebars
const STEP = 16; // pixels of an arrow

/**
 * @param {object} options
 * @param {HTMLElement} options.chat
 * @param {{ left: HTMLElement, right: HTMLElement }} options.nodes
 * @param {(where: string) => void} options.take a sidebar that still slides stays where it is
 * @param {() => void} options.redraw
 * @returns {(seen: { left: boolean, right: boolean }) => void} puts the widths for the sidebars that are beside the conversation
 */
export function createEdges({ chat, nodes, take, redraw }) {
  const asked = JSON.parse(localStorage.getItem(KEPT) ?? "{}");
  let seen = { left: false, right: false };
  let widths;

  function put() {
    widths = widthsOf(PIXELS, asked, innerWidth, seen);
    for (const [where, { least, now, most }] of Object.entries(widths)) {
      chat.style.setProperty(`--${where}`, `${now}px`);
      Object.assign(edges[where], { ariaValueNow: now, ariaValueMin: least, ariaValueMax: most });
    }
  }

  function ask(where, width) {
    const { least, most } = widths[where];
    asked[where] = width && Math.max(least, Math.min(width, most));
    put();
    redraw();
  }
  const save = () => localStorage.setItem(KEPT, JSON.stringify(asked));

  const edges = Object.fromEntries(Object.entries(nodes).map(([where, node]) => {
    const edge = Object.assign(element("div", "edge"), { tabIndex: 0, role: "separator", ariaOrientation: "vertical", ariaLabel: `Width of the ${where} sidebar` });
    const side = where === "left" ? 1 : -1; // to where it grows
    let from; // where the pointer took it, and how wide it was

    edge.setAttribute("aria-controls", node.id);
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
    edge.addEventListener("keydown", (event) => {
      const step = { ArrowLeft: -STEP, ArrowRight: STEP }[event.key];
      if (!step || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      ask(where, widths[where].now + step * side);
      save();
    });
    node.append(edge);
    return [where, edge];
  }));

  return (now) => {
    seen = now;
    put();
  };
}
