/** A row of a sidebar that the mouse carries: to another place of its part, or to the favorites and out of them. */
import { element } from "./element.js";
import { isCalm } from "./motion.js";

const DRAGGED = 4; // pixels, before it is not a click
const LANDS_MS = 160;
const BESIDE = 10; // pixels, so the line where it goes is seen beside it

/**
 * @param {object} options
 * @param {any} options.navigation
 * @param {any} options.stage
 * @param {(where: string) => any[]} options.rowsOf all the rows of a side, as they were drawn
 * @param {{ draw: () => void, taken: () => void, redraw: () => void }} options.on `draw` draws both sidebars at once
 */
export function createShift({ navigation, stage, rowsOf, on }) {
  const { moving } = navigation;
  let press; // the row that is pressed
  let carried; // with its `copy` under the mouse, and the row that it goes `before` in a `list`, or none for its end
  let isDropped = false; // so the click of the same button is not another one

  const placed = (list, check) => [...list.children].filter(({ row }) => row && check(row));
  const canStay = (list, own) => own.apart === "favorite" ? [] : placed(list, (row) => !row.page && moving.canMove(row));

  function lift({ node, row, where, x, y }) {
    const { left, top, width } = node.getBoundingClientRect();
    const copy = Object.assign(element("div", "fly row-fly", node.cloneNode(true)), { ariaHidden: "true", popover: "manual" });
    copy.style.width = `${width}px`;
    document.body.append(copy);
    copy.showPopover();
    node.classList.add("dragged");
    document.documentElement.classList.add("carries");
    carried = { node, row, where, copy, list: node.parentNode, by: { x: x - left, y: y - top } };
    on.taken();
    moving.take(row);
  }

  function unmark() {
    for (const node of document.querySelectorAll(".row.before, .row.after")) node.classList.remove("before", "after");
  }

  /** The list that is under the mouse where the row can be left, with its rows. */
  function listAt(x, y) {
    const isOver = (part) => {
      const { left, right, top, bottom } = part.node.getBoundingClientRect();
      return stage.sides[part.side].isSeen && x >= left && x <= right && y >= top && y <= bottom;
    };
    const favorites = stage.partOf("favorites");
    if (favorites && isOver(favorites)) {
      if (moving.over()) on.draw();
      return { isFavorites: true, all: placed(favorites.content.children[1] ?? element("div"), ({ apart }) => apart === "favorite") };
    }
    const own = stage.parts.find(({ content }) => content.contains(carried.list));
    return own && isOver(own) ? { all: canStay(carried.list, carried.row) } : undefined;
  }

  function move(x, y) {
    const { copy, by, node } = carried;
    copy.style.transform = `translate(${x - by.x + BESIDE}px, ${y - by.y}px)`;
    const to = listAt(x, y);
    unmark();
    carried.to = to;
    if (!to?.all.length) return;
    const { all } = to;
    const middle = y - by.y + copy.offsetHeight / 2;
    const at = all.findIndex((one) => one.getBoundingClientRect().top + one.offsetHeight / 2 > middle);
    to.next = all[at];
    to.isSame = all.includes(node) && (to.next === node || all[(at < 0 ? all.length : at) - 1] === node);
    if (to.isSame) return;
    if (to.next) to.next.classList.add("before");
    else all.at(-1).classList.add("after");
  }

  function leave(isLeft) {
    const { node, row, where, copy, to } = carried;
    const mark = document.querySelector(".row.before, .row.after") ?? (isLeft && to?.isFavorites ? stage.partOf("favorites").content : node);
    const { left, top, height } = mark.getBoundingClientRect();
    const goes = `translate(${left}px, ${mark.classList.contains("after") ? top + height : top}px)`;
    carried = undefined;
    unmark();
    node.classList.remove("dragged");
    document.documentElement.classList.remove("carries");
    if (isLeft && to?.isSame) moving.leave();
    else if (isLeft && to?.isFavorites) moving.leave({ before: to.next?.row.channel ?? null });
    else moving.leave({ out: isLeft });
    if (isLeft && to && !to.isFavorites && !to.isSame && to.all.length) {
      const rows = rowsOf(where);
      navigation.click(where, row.id, { index: to.next ? rows.indexOf(to.next.row) : rows.indexOf(to.all.at(-1).row) + 1 });
    }
    const lands = copy.animate([{ transform: copy.style.transform }, { transform: goes, opacity: 0.4 }], { duration: isCalm() ? 0 : LANDS_MS, easing: "ease-out" });
    lands.onfinish = () => copy.remove();
    on.redraw();
  }

  function cancel() {
    press = undefined;
    if (!carried) return;
    isDropped = true;
    leave(false);
  }

  addEventListener("pointerdown", ({ isPrimary }) => { if (isPrimary) isDropped = false; }, { capture: true });
  addEventListener("pointermove", ({ clientX: x, clientY: y, isPrimary }) => {
    if (!isPrimary || (!press && !carried)) return;
    if (!carried) {
      if (Math.hypot(x - press.x, y - press.y) < DRAGGED) return;
      if (!press.node.isConnected) return cancel();
      lift(press);
    }
    move(x, y);
  });
  addEventListener("pointerup", ({ isPrimary }) => {
    if (!isPrimary) return;
    press = undefined;
    if (!carried) return;
    isDropped = true;
    leave(true);
  });
  addEventListener("pointercancel", ({ isPrimary }) => { if (isPrimary) cancel(); });
  addEventListener("blur", cancel); // it can be let go out of the window
  addEventListener("click", (event) => {
    if (!isDropped) return;
    isDropped = false;
    event.stopPropagation();
    event.preventDefault();
  }, { capture: true });
  addEventListener("contextmenu", (event) => {
    if (!carried) return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  }, { capture: true });
  addEventListener("keydown", (event) => {
    if (!carried) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.key === "Escape") cancel();
  }, { capture: true });

  return {
    /** The mouse is down on a row. */
    press(node, where, x, y) { if (moving.canTake(node.row)) press = { node, row: node.row, where, x, y }; },
    isCarrying: () => Boolean(carried),
  };
}
