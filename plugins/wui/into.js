/** A line of a list that is carried into another one that takes it, like a file into a folder. It is taken as the parts of the sidebars, and moves as their rows. */
import { createGrip, rollOf } from "./hand.js";
import { HOLD } from "./menu.js";
import { copyOf, land } from "./shift.js";

/**
 * @param {HTMLElement} page what scrolls
 * @param {{ center: any, menu: (line: any, at: { x: number, y: number }) => void }} options `menu` is for a finger that holds a line and does not move it
 */
export function createInto(page, { center, menu }) {
  let carried; // the `id` of the line, with its `copy` under the hand and the line that it goes `to`

  const lineOf = (id) => [...page.querySelectorAll(".thin")].find(({ stop }) => stop === id);

  function under({ id, x, y }) {
    const { left, right, top, bottom } = page.getBoundingClientRect();
    if (x < left || x > right || y < top || y > bottom) return undefined;
    return [...page.querySelectorAll(".thin")].find((one) => {
      const box = one.getBoundingClientRect();
      return y >= box.top && y < box.bottom && x >= box.left && x <= box.right && center.takes(id, one.stop);
    });
  }

  function mark() {
    for (const one of page.querySelectorAll(".thin")) {
      one.classList.toggle("dragged", one.stop === carried?.id);
      one.classList.toggle("aimed", Boolean(carried?.to) && one === carried.to);
    }
  }

  function follow(before) {
    const mine = carried;
    requestAnimationFrame((now) => {
      if (!mine || carried !== mine) return;
      const { top } = page.getBoundingClientRect();
      page.scrollTop += rollOf(mine.y, top, page.clientHeight, Math.min(50, now - before) / 1000);
      aim();
      follow(now);
    });
  }

  function aim() {
    const { copy, by, x, y } = carried;
    copy.style.transform = `translate(${x - by.x}px, ${y - by.y}px)`;
    carried.to = under(carried);
    mark();
  }

  createGrip({
    isCarrying: () => Boolean(carried),
    find(target) {
      const line = target.closest?.(".thin");
      return line && page.contains(line) && !target.closest('[aria-haspopup="menu"]') && center.canTake(line.stop) ? { id: line.stop } : undefined;
    },
    lift({ id, x, y, isTouch }) {
      const line = lineOf(id);
      if (!line) return;
      const { left, top, width } = line.getBoundingClientRect();
      carried = { id, x, y, isTouch, from: { x, y }, by: { x: x - left, y: y - top }, copy: copyOf(line, width) };
      document.documentElement.classList.add("carries");
      aim();
      follow(performance.now());
    },
    move(x, y) {
      Object.assign(carried, { x, y });
      aim();
    },
    drop(isLeft) {
      const { id, copy, to, x, y, isTouch, from } = carried;
      const line = lineOf(id);
      const { left, top } = (isLeft && to ? to : line ?? copy).getBoundingClientRect();
      carried = undefined;
      mark();
      document.documentElement.classList.remove("carries");
      land(copy, left, top);
      if (isLeft && to) void center.moveInto(id, to.stop);
      else if (isLeft && line && isTouch && Math.hypot(x - from.x, y - from.y) <= HOLD.still) menu(line, { x, y });
    },
  });
}
