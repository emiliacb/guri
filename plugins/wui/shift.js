/** A row of a sidebar that the mouse carries: to another place of its part, or to the favorites and out of them. */
import { element } from "./element.js";
import { HOLD, openHeld } from "./menu.js";
import { isCalm } from "./motion.js";
import { phone } from "./phone.js";

const DRAGGED = 4; // pixels, before it is not a click
const LANDS_MS = 160;
export const BESIDE = 10; // pixels that it is narrower than its sidebar, so the line where it goes is seen beside it

const placed = (list, check) => [...list.children].filter(({ row }) => row && check(row));

/** The rows of Favorites that are seen. */
export const favoriteRows = (stage) => placed(stage.partOf("favorites")?.content.children[1] ?? element("div"), ({ apart }) => apart === "favorite");

/** The first of some rows that has its middle below another one. */
export const nextTo = (all, middle) => all.find((one) => one.getBoundingClientRect().top + one.offsetHeight / 2 > middle);

export function unmark() {
  for (const node of document.querySelectorAll(".row.before, .row.after")) node.classList.remove("before", "after");
}

/** The line where something goes, before one of some rows or below the last one. */
export function markIn(all, next) {
  if (next) next.classList.add("before");
  else all.at(-1)?.classList.add("after");
}

/** Where the left of something so wide goes, so it is not cut: inside of the sidebar that the mouse is in, and out of it only as the mouse goes away. */
export function keptIn(stage, mouse, free, wide) {
  const side = mouse > innerWidth / 2 ? "right" : "left";
  const box = stage.sides[side].isSeen && stage.parts.find((part) => part.side === side)?.node.getBoundingClientRect();
  const there = box && box.right - wide;
  const inside = box ? Math.max(there - 3 * Math.max(0, box.left - mouse), Math.min(there + 3 * Math.max(0, mouse - box.right), free)) : free;
  return Math.max(0, Math.min(innerWidth - wide, inside));
}

/** What is seen of a row under the hand, over all of the page. */
export function copyOf(node, wide) {
  const copy = Object.assign(element("div", "fly row-fly", node.cloneNode(true)), { ariaHidden: "true", popover: "manual" });
  copy.style.width = `${wide}px`;
  document.body.append(copy);
  copy.showPopover();
  return copy;
}

/** It goes from the hand to where it is left, or back. */
export function land(copy, left, top) {
  const lands = copy.animate([{ transform: copy.style.transform }, { transform: `translate(${left}px, ${top}px)`, opacity: 0.4 }], { duration: isCalm() ? 0 : LANDS_MS, easing: "ease-out" });
  lands.onfinish = () => copy.remove();
}

/**
 * @param {object} options
 * @param {any} options.navigation
 * @param {any} options.stage
 * @param {HTMLElement} options.places the list of the column
 * @param {{ draw: () => void, taken: () => void, redraw: () => void }} options.on `draw` draws both sidebars at once
 */
export function createShift({ navigation, stage, places, on }) {
  const { moving } = navigation;
  let press; // the row that is pressed
  let carried; // with its `copy` under the mouse, and the row that it goes `before` in a `list`, or none for its end
  let isDropped = false; // so the click of the same button is not another one
  let finger; // that is on a row of a phone, and `isHeld` once it stayed long enough to carry it

  const canStay = (list, own) => own.apart === "favorite" ? [] : placed(list, (row) => !row.page && moving.canMove(row));

  function lift({ node, row, where, x, y }) {
    const { left, top, width } = node.getBoundingClientRect();
    const copy = copyOf(node, width - BESIDE);
    node.classList.add("dragged");
    document.documentElement.classList.add("carries");
    carried = { node, row, where, copy, list: node.parentNode, by: { x: x - left, y: y - top } };
    on.taken();
    moving.take(row);
    on.draw(); // Favorites comes, if it was hidden
  }

  const isIn = (node, x, y) => {
    const { left, right, top, bottom } = node.getBoundingClientRect();
    return x >= left && x <= right && y >= top && y <= bottom;
  };
  const isOver = (part, x, y, node = part.node) => stage.sides[part.side].isSeen && isIn(node, x, y);
  const ownPart = () => stage.parts.find(({ content }) => content.contains(carried.list));
  const isOnSide = (x, y) => ["left", "right"].some((side) => stage.sides[side].isSeen && isIn(document.getElementById(side), x, y));
  const isOnPlaces = (x, y) => !isOnSide(x, y) && places.checkVisibility() && isIn(places.parentElement, x, y);

  /** Favorites, in a sidebar or in the column, if they are under the mouse. */
  function favoritesAt(x, y) {
    const part = stage.partOf("favorites");
    const isTab = carried && carried.row.apart !== "favorite" && !moving.isOver() && ownPart() === part; // the rows are of the other tab, which puts them in order
    const isPart = part && isOver(part, x, y, isTab ? [...part.head.querySelectorAll(".part-tab")].find((tab) => tab.of === "favorites") : undefined);
    if (!isPart && !(isOnPlaces(x, y) && navigation.column()?.id === "favorites")) return undefined;
    if (moving.over()) on.draw();
    return { isFavorites: true, ...(isPart ? { all: favoriteRows(stage), node: part.content } : { all: placed(places.children[1], ({ apart }) => apart === "favorite"), node: places }) };
  }

  /** The list that is under the mouse where the row can be left, with its rows. Any other place of a sidebar takes a favorite out, and has no rows. */
  function listAt(x, y) {
    const favorites = favoritesAt(x, y);
    if (favorites) return favorites;
    const own = ownPart();
    if (own && isOver(own, x, y)) return { all: canStay(carried.list, carried.row) };
    if (isOnSide(x, y)) return { all: [] };
    if (!isOnPlaces(x, y)) return undefined;
    return { all: places.contains(carried.list) ? canStay(carried.list, carried.row) : [] };
  }

  function move(x, y) {
    const { copy, by, node, where } = carried;
    copy.style.transform = `translate(${where === "column" ? x - by.x : keptIn(stage, x, x - by.x, copy.offsetWidth)}px, ${y - by.y}px)`;
    const to = listAt(x, y);
    unmark();
    carried.to = to;
    if (!to?.all.length) return;
    const { all } = to;
    const middle = y - by.y + copy.offsetHeight / 2;
    to.next = nextTo(all, middle);
    const at = all.indexOf(to.next);
    to.isSame = all.includes(node) && (to.next === node || all[(at < 0 ? all.length : at) - 1] === node);
    if (to.isSame) return;
    markIn(all, to.next);
  }

  function leave(isLeft) {
    const { node, row, where, copy, to } = carried;
    const mark = document.querySelector(".row.before, .row.after") ?? (isLeft && to?.isFavorites ? to.node : node);
    const { left, top, height } = mark.getBoundingClientRect();
    const down = mark.classList.contains("after") ? top + height : top;
    carried = undefined;
    unmark();
    node.classList.remove("dragged");
    document.documentElement.classList.remove("carries");
    if (isLeft && to && !to.isFavorites && !to.isSame && to.all.length) {
      const { id } = (to.next ?? to.all.at(-1)).row;
      const at = navigation.sidebar(where).rows.findIndex((one) => one.id === id); // the page draws nothing while a row is carried, and others can have come or gone
      if (at >= 0) navigation.click(where, row.id, { index: to.next ? at : at + 1 }); // before Favorites goes away, which changes the numbers of the rows
    }
    if (isLeft && to?.isSame) moving.leave();
    else if (isLeft && to?.isFavorites) moving.leave({ before: to.next?.row.favorite ?? null });
    else moving.leave({ out: isLeft && Boolean(to) });
    land(copy, left, down);
    on.redraw();
  }

  function cancel() {
    press = undefined;
    forget();
    if (!carried) return;
    isDropped = true;
    leave(false);
  }

  function forget() {
    clearTimeout(finger?.timer);
    finger = undefined;
  }

  const holdStill = (event) => { if ((carried || finger?.isHeld) && event.cancelable) event.preventDefault(); };

  addEventListener("pointerdown", ({ target, isPrimary, pointerType, clientX: x, clientY: y }) => {
    if (!isPrimary || pointerType !== "touch" || !phone.matches || target.closest?.(".act")) return;
    const node = target.closest?.(".part-rows > .row");
    const where = node?.closest("nav")?.id;
    if (!where || !node.row || node.row.page) return;
    forget();
    target.addEventListener("touchmove", holdStill, { passive: false }); // its own events go on also if it is drawn again
    const mine = finger = { node, row: node.row, where, x, y };
    mine.timer = setTimeout(() => {
      mine.isHeld = true;
      mine.timer = setTimeout(() => {
        finger = undefined;
        if (node.isConnected) openHeld(node, mine);
      }, HOLD.menu - HOLD.ms);
    }, HOLD.ms);
  });
  addEventListener("pointerdown", ({ isPrimary }) => { if (isPrimary) isDropped = false; }, { capture: true });
  addEventListener("pointermove", ({ clientX: x, clientY: y, isPrimary }) => {
    if (isPrimary && finger && Math.hypot(x - finger.x, y - finger.y) > HOLD.still) {
      if (finger.isHeld && finger.node.isConnected && moving.canTake(finger.row)) lift(finger);
      forget();
    }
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
    forget();
    setTimeout(() => { isDropped = false; }); // no click comes when what was pressed is not there now, and it would take the next one
    if (!carried) return;
    isDropped = true;
    leave(true);
  });
  addEventListener("pointercancel", ({ isPrimary }) => { if (isPrimary) cancel(); });
  addEventListener("contextmenu", (event) => {
    if (!finger || !event.isTrusted) return; // the one of the browser for a finger that stays, which is not at the time of the page
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true });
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
    /** What the ones that carry a row of the center need to leave it among the favorites. */
    favorites: {
      canTake: moving.canTake,
      take(row) {
        moving.take(row);
        on.draw();
      },
      /** @returns {any} where it would go, which leave() needs, or nothing if it is not over them */
      aim(x, y) {
        unmark();
        const to = favoritesAt(x, y);
        if (!to) return undefined;
        const next = nextTo(to.all, y);
        markIn(to.all, next);
        return { node: to.node, next };
      },
      leave(to) {
        unmark();
        moving.leave(to && { before: to.next?.row.favorite ?? null });
        on.redraw();
      },
    },
  };
}
