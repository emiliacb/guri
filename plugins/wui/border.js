/** The border under a part, which says how many of its rows are seen: the mouse pulls it, two clicks show them all, and it has its own keys. */
import { LEAST_ROWS } from "/ui.js";
import { element } from "./element.js";
import { project, rubber, speedOf } from "./spring.js";

const GAP = 2;
const BEYOND = 60; // pixels that it gives past its ends

/**
 * @param {object} options
 * @param {any} options.stage
 * @param {any} options.parts what createParts() gives
 * @param {(how: { speed?: number, now?: boolean }) => void} options.draw both sidebars at once
 */
export function createBorders({ stage, parts, draw }) {
  const rowsIn = ({ full }) => Math.ceil((full + GAP) / (stage.row + GAP));

  function save(part, rows, how) {
    const all = rows >= rowsIn(part);
    if (!all || part.group.most) parts.change({ part: part.group.front, rows: all ? null : rows });
    draw(how);
  }

  stage.before.push(() => {
    const { part, had, from, y, isHeld } = stage.pull ?? {};
    if (!part) return;
    if (!isHeld()) return cancel(); // another screen took the part away or moved it, and then its border hears nothing more
    const wants = had + y - from;
    const least = Math.min(part.full, LEAST_ROWS * (stage.row + GAP) - GAP);
    part.live = wants < least ? least + rubber(wants - least, BEYOND) : wants > part.full ? part.full + rubber(wants - part.full, BEYOND) : wants;
    stage.place({ after: part });
  });

  function cancel() {
    stage.pull.part.live = undefined;
    stage.pull = undefined;
    for (const one of document.querySelectorAll(".lined")) one.classList.remove("lined");
    draw({});
  }

  function letGo() {
    const { part, past } = stage.pull;
    const { y: speed } = speedOf(past);
    const rows = Math.max(LEAST_ROWS, Math.round(((part.live ?? part.tall) + project(speed) + GAP) / (stage.row + GAP)));
    stage.pull = undefined;
    part.live = undefined;
    save(part, rows, { speed });
  }

  return function borderOf(part) {
    const node = Object.assign(element("div", "part-border"), { role: "separator", tabIndex: 0, ariaOrientation: "horizontal" });
    /** The next part goes over it, so that one draws the line. */
    function line(isOn) {
      const mine = stage.inSide(part.side);
      const next = mine[mine.indexOf(part) + 1]?.node ?? stage.sides[part.side].end;
      for (const one of document.querySelectorAll(".lined")) one.classList.remove("lined");
      next.classList.toggle("lined", isOn);
    }
    node.addEventListener("pointerdown", (event) => {
      if (event.button || !event.isPrimary) return;
      const { clientY: y, pointerId } = event;
      event.stopPropagation();
      node.setPointerCapture(pointerId);
      const mine = stage.inSide(part.side);
      const below = mine[mine.indexOf(part) + 1];
      const end = below ? below.y.x - below.air : stage.sides[part.side].endY.x; // where it is now, also in the middle of its way
      stage.pull = { part, had: Math.max(0, end - part.y.x - (part.group.bare ? 0 : stage.row + GAP)), from: y, y, past: [{ x: 0, y, at: performance.now() }], isHeld: () => node.hasPointerCapture(pointerId) };
      stage.wake();
    });
    node.addEventListener("pointermove", ({ clientY: y }) => {
      if (!stage.pull) return;
      stage.pull.y = y;
      stage.pull.past.push({ x: 0, y, at: performance.now() });
    });
    node.addEventListener("pointercancel", () => { if (stage.pull) cancel(); });
    node.addEventListener("lostpointercapture", () => {
      if (!stage.pull) return;
      line(false);
      letGo();
    });
    node.addEventListener("pointerenter", () => { if (!stage.hand && !stage.pull) line(true); });
    node.addEventListener("pointerleave", () => { if (!stage.pull) line(false); });
    node.addEventListener("focus", () => line(node.matches(":focus-visible")));
    node.addEventListener("blur", () => line(false));
    node.addEventListener("dblclick", () => save(part, Infinity));
    node.addEventListener("keydown", (event) => {
      const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      save(part, Math.max(LEAST_ROWS, (part.group.most ?? rowsIn(part)) + step), { now: true });
    });
    return node;
  };
}
