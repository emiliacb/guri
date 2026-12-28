/** A line of a list that is carried into another one that takes it, like a file into a folder, or to the favorites. It is taken as the parts of the sidebars, and moves as their rows. */
import { createGrip, rollOf } from "./hand.js";
import { HOLD } from "./menu.js";
import { BESIDE, copyOf, land } from "./shift.js";

const WIDE = 240; // of a line over the favorites, or it would cover them

/**
 * @param {HTMLElement} page what scrolls
 * @param {{ center: any, favorites: () => any, menu: (line: any, at: { x: number, y: number }) => void }} options `favorites` is what createShift() has, and `menu` is for a finger that holds a line and does not move it
 */
export function createInto(page, { center, favorites, menu }) {
  let carried; // the `id` of the line, with its `copy` under the hand and the line that it goes `to`, or its place among the `favorites`

  const lineOf = (id) => [...page.querySelectorAll(".entry")].find(({ stop }) => stop === id);

  function under({ id, x, y }) {
    const { left, right, top, bottom } = page.getBoundingClientRect();
    if (x < left || x > right || y < top || y > bottom) return undefined;
    return [...page.querySelectorAll(".entry")].find((one) => {
      const box = one.getBoundingClientRect();
      return y >= box.top && y < box.bottom && x >= box.left && x <= box.right && center.takes(id, one.stop);
    });
  }

  function mark() {
    for (const one of page.querySelectorAll(".entry")) {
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
    const { copy, by, x, y, row, width } = carried;
    carried.favorites = row && favorites().aim(x, y);
    copy.classList.toggle("narrow", Boolean(carried.favorites));
    copy.style.width = `${carried.favorites ? WIDE : width}px`;
    copy.style.transform = `translate(${x - (carried.favorites ? BESIDE : by.x)}px, ${y - by.y}px)`;
    carried.to = carried.favorites ? undefined : under(carried);
    mark();
  }

  createGrip({
    isCarrying: () => Boolean(carried),
    find(target, isTouch) {
      const line = target.closest?.(".entry");
      if (!line || !page.contains(line) || target.closest('[aria-haspopup="menu"], .acts')) return undefined;
      const row = isTouch ? undefined : center.rowOf(line.stop); // a finger only takes what goes into another line, so its menu opens at once
      const isFavorable = row && favorites().canTake(row);
      return isFavorable || center.canTake(line.stop) ? { id: line.stop, row: isFavorable ? row : undefined } : undefined;
    },
    lift({ id, row, x, y, isTouch }) {
      const line = lineOf(id);
      if (!line) return;
      const { left, top, width } = line.getBoundingClientRect();
      carried = { id, row, width, x, y, isTouch, from: { x, y }, by: { x: x - left, y: y - top }, copy: copyOf(line, width) };
      document.documentElement.classList.add("carries");
      if (row) favorites().take(row);
      aim();
      follow(performance.now());
    },
    move(x, y) {
      Object.assign(carried, { x, y });
      aim();
    },
    drop(isLeft) {
      const { id, row, copy, to, favorites: place, x, y, isTouch, from } = carried;
      const line = lineOf(id);
      const { left, top } = (isLeft ? to ?? place?.next ?? place?.node ?? line ?? copy : line ?? copy).getBoundingClientRect();
      carried = undefined;
      mark();
      document.documentElement.classList.remove("carries");
      land(copy, left, top);
      if (row) favorites().leave(isLeft ? place : undefined);
      if (isLeft && to) void center.moveInto(id, to.stop);
      else if (isLeft && line && isTouch && Math.hypot(x - from.x, y - from.y) <= HOLD.still) menu(line, { x, y });
    },
  });
}
