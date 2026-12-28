/** The part of a sidebar that the mouse or a finger carries: from where it was taken to where it is left, or to where it is thrown. */
import { element } from "./element.js";
import { HOLD, openHeld } from "./menu.js";
import { isCalm } from "./motion.js";
import { phone } from "./phone.js";
import { BESIDE, favoriteRows, keptIn, markIn, nextTo, unmark } from "./shift.js";
import { MOVE, Spring, THROWN, moveOf, speedOf, within } from "./spring.js";

const START = 5; // pixels, before it is not a click
const PRESSED = 0.982;
const CARRIED = 0.97;
const TOGETHER = 0.32; // seconds to be a tab
const FEW = 5; // rows that are seen of what is carried
const EDGE = 56; // pixels of a list where it goes on by itself
const FASTEST = 1100; // pixels a second there
const SLOW = { speed: 260, seconds: 0.11 }; // of who wants to leave it with another one, and does not only go over it
const THROW = 500; // pixels a second
const STAYS = 5; // pixels that do not change the place, so it does not go to and fro
const ASIDE = { joins: 32, stays: 16 }; // pixels to the right of the titles, where it is a tab
const GAP = 2;
const AIR = 14;
const RIM = 4; // of the surface, around the part

/** How many pixels a list goes on by itself in some seconds, with something at `y` near its ends. */
export function rollOf(y, top, room, seconds) {
  const [up, down] = [EDGE - (y - top), y - top - room + EDGE].map((over) => within(over / EDGE));
  return (down ** 2 - up ** 2) * FASTEST * seconds;
}

/**
 * How anything is taken and left: the mouse takes it when it moves, and a finger when it holds it. Escape, the other button or leaving the window put it back.
 * @param {object} options
 * @param {(target: Element) => any} options.find what is pressed there, if it can be taken
 * @param {() => boolean} options.isCarrying
 * @param {(press: any) => void} options.lift takes what is pressed, from where it was pressed: `x` and `y`
 * @param {(x: number, y: number) => void} options.move
 * @param {(isLeft: boolean) => void} options.drop
 * @param {(press: any) => void} [options.pressed]
 * @param {(press: any) => void} [options.released]
 * @param {() => boolean} [options.hasMenu] whether a finger that holds it and does not move it has its menu, and it is taken once it moves
 */
export function createGrip({ find, isCarrying, lift, move, drop, pressed = () => {}, released = () => {}, hasMenu = () => false }) {
  let press;
  let isDropped = false; // so the click of the same button is not another one

  function letGo() {
    if (!press) return;
    clearTimeout(press.timer);
    released(press);
    press = undefined;
  }
  function end(isLeft) {
    if (isCarrying()) {
      isDropped = true;
      drop(isLeft);
    }
    letGo();
  }
  const cancel = () => end(false);
  const holdStill = (event) => { if ((isCarrying() || press?.isHeld) && event.cancelable) event.preventDefault(); };

  addEventListener("pointerdown", ({ target, button, isPrimary, clientX: x, clientY: y, pointerType }) => {
    isDropped = false;
    const found = !button && isPrimary && !isCarrying() && find(target, pointerType !== "mouse");
    if (!found) return;
    const mine = press = { ...found, x, y, isTouch: pointerType !== "mouse" };
    pressed(mine);
    if (!mine.isTouch) return;
    target.addEventListener("touchmove", holdStill, { passive: false }); // its own events go on also if it is drawn again
    mine.timer = setTimeout(() => {
      if (press !== mine || isCarrying()) return;
      if (!hasMenu()) {
        mine.isOn = true;
        return lift(mine);
      }
      mine.isHeld = true;
      mine.timer = setTimeout(() => {
        if (press !== mine || isCarrying()) return;
        letGo();
        openHeld(target, mine);
      }, HOLD.menu - HOLD.ms);
    }, HOLD.ms);
  });
  addEventListener("pointermove", ({ clientX: x, clientY: y, isPrimary }) => {
    if (!press || !isPrimary) return;
    if (isCarrying()) return move(x, y);
    const far = Math.hypot(x - press.x, y - press.y);
    if (press.isOn) return;
    if (press.isTouch && !press.isHeld) {
      if (far > HOLD.still) letGo();
    } else if (press.isTouch ? far > HOLD.still : far >= START) {
      clearTimeout(press.timer);
      press.isOn = true;
      lift(press); // from where it was pressed, or it would stay behind the hand
      if (isCarrying()) move(x, y);
    }
  });
  addEventListener("pointerup", ({ isPrimary }) => {
    if (!isPrimary) return;
    setTimeout(() => { isDropped = false; }); // no click comes when what was pressed is not there now, and it would take the next one
    if (press) end(true);
  });
  addEventListener("pointercancel", ({ isPrimary }) => { if (press && isPrimary) cancel(); });
  addEventListener("blur", cancel); // it can be let go out of the window
  addEventListener("click", (event) => {
    if (!isDropped) return;
    isDropped = false;
    event.stopPropagation();
    event.preventDefault();
  }, { capture: true });
  addEventListener("contextmenu", (event) => {
    if (!press?.isTouch && !isCarrying()) return;
    event.preventDefault();
    event.stopPropagation();
    if (isCarrying() && !press?.isTouch) cancel();
  }, { capture: true });
  addEventListener("keydown", (event) => {
    if (!isCarrying()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.key === "Escape") cancel();
  }, { capture: true });

  return {
    letGo,
    /** Something that is taken without pressing it first, like what is still on its way. */
    hold(what) { press = { ...what, isOn: true }; },
  };
}

const same = (a, b) => a?.before === b?.before && a?.side === b?.side && a?.i === b?.i && Boolean(a?.join) === Boolean(b?.join) && Boolean(a?.link) === Boolean(b?.link);

/**
 * @param {object} options
 * @param {any} options.stage
 * @param {any} options.parts what createParts() gives
 * @param {any} options.sides where the sidebars are
 * @param {{ copy: (id: string) => any, draw: () => void, taken: () => void }} options.on `copy` draws a part alone, and `draw` both sidebars at once
 */
export function createHand({ stage, parts, sides, on }) {
  const { flies, fade } = stage;

  const root = document.documentElement;
  const heightOf = ({ fly }) => stage.row / (fly.tall + 2 * RIM);

  // ─── What is seen in the hand ─────────────────────────────────────────────────────────────────

  let drawers = []; // that are open
  /** Over all, also over a drawer, which is in the top layer of the browser and goes over the ones that came before it. */
  function raise(node) {
    if (node.matches(":popover-open")) node.hidePopover();
    node.showPopover();
  }

  /** Draws the part in its surface, as it is where it would go: a link with its icon, or a list with its title. */
  function dress(id, { card, back, shade }) {
    const { inside, body, content, turn, total, group } = on.copy(id);
    for (const one of inside.querySelectorAll("button")) one.tabIndex = -1;
    card.replaceChildren(inside);
    card.style.transform = ""; // to measure it whole
    const isOpen = !group.folded && content.offsetHeight > 0;
    const most = group.most ? group.most * (stage.row + GAP) - GAP : Infinity;
    const seen = isOpen ? Math.min(content.offsetHeight, most) : 0;
    body.style.height = `${seen}px`;
    body.style.visibility = isOpen ? "" : "hidden";
    body.scrollTop = stage.parts.find((one) => one.group.front === id)?.body.scrollTop ?? 0;
    const top = body.getBoundingClientRect().top;
    const rows = isOpen ? [...content.querySelectorAll(".part-rows > *, .note")].map((one) => ({ node: one, top: one.getBoundingClientRect().top - top, tall: one.offsetHeight })).filter((one) => one.tall && one.top + one.tall > 0 && one.top < seen) : [];
    if (turn) {
      turn.toggleAttribute("data-open", isOpen);
      total.style.opacity = isOpen ? 0 : 1;
    }
    const last = rows[Math.min(FEW, rows.length) - 1];
    const tall = stage.row + (last ? GAP + Math.min(seen, last.top + last.tall) : 0);
    back.style.height = shade.style.height = `${tall + 2 * RIM}px`;
    return { rows, tall, titled: group.titled, isFull: group.rows.length > 0 };
  }

  function newFly(id, { x, y, grab, isTab, scale = 1, wide }) {
    const [shade, back, face] = ["fly-shade", "fly-back", "fly-face"].map((name) => element("i", name));
    const card = element("div", "fly-card");
    const pill = element("div", "fly-pill", face, element("span", "", parts.titleOf(id)));
    const node = Object.assign(element("div", "fly", shade, back, card, pill), { ariaHidden: "true", popover: "manual" });
    card.style.width = `${wide}px`;
    back.style.width = shade.style.width = `${wide + 2 * RIM}px`;
    document.body.append(node);
    raise(node);

    const fly = {
      id, node, card, pill, shade, back, face, wide, grab, pillWide: pill.offsetWidth, lands: false, past: [],
      x: new Spring(x), y: new Spring(y), scale: new Spring(scale, 0.001), tab: new Spring(isTab ? 1 : 0, 0.004), up: new Spring(0, 0.004), ...dress(id, { card, back, shade }),
    };
    node.addEventListener("pointerdown", (event) => {
      if (!fly.lands || event.button || !event.isPrimary || stage.hand) return;
      event.preventDefault();
      event.stopPropagation();
      catchAgain(fly, event);
    });
    flies.add(fly);
    return fly;
  }

  /** Where it goes it is a tab with its name, or one row of the favorites. */
  function shape(fly, isRow) {
    if (Boolean(fly.isRow) === isRow) return;
    fly.isRow = isRow;
    fly.pill.classList.toggle("is-row", isRow);
    fly.pill.style.width = isRow ? `${fly.wide - BESIDE}px` : "";
    fly.pill.lastChild.replaceChildren(isRow ? fly.card.querySelector(".part-top").cloneNode(true) : parts.titleOf(fly.id));
    fly.pillWide = fly.pill.offsetWidth;
  }

  /** It is one surface alone, which goes from the size of the part to the one of its tab. */
  stage.fly = (fly, seconds) => {
    if (fly.lands) {
      const spot = landing(fly);
      if (spot) [fly.x.to, fly.y.to] = [spot.x, spot.y];
      fly.x.step(seconds);
      fly.y.step(seconds);
    }
    for (const spring of [fly.scale, fly.tab, fly.up]) spring.step(seconds);
    const [tab, up, scale] = [within(fly.tab.x), within(fly.up.x), fly.scale.x];
    const mix = (whole, small) => whole + (small - whole) * tab;
    const off = fly.isRow ? 0 : Math.max(0, fly.grab.x - fly.pillWide + 10) * (fly.lands ? up : 1); // the tab is under the hand
    const [x, y] = [fly.grab.x * (1 - scale), fly.grab.y * (1 - scale)];
    const [wide, high] = [mix(scale, fly.pillWide / (fly.wide + 2 * RIM)), mix(scale, heightOf({ fly }))];
    const surface = `${moveOf(mix(x - RIM * scale, off), mix(y - RIM * scale, 0))} scale(${wide.toFixed(4)}, ${high.toFixed(4)})`;
    const ends = within((tab - 0.86) / 0.12);
    const inner = moveOf(mix(x, off), mix(y, 0), mix(scale, 1));
    const isIcon = fly.lands && stage.parts.some(({ isFull, ids }) => isFull && ids.includes(fly.id));

    fly.node.style.transform = moveOf(fly.x.x + (fly.isRow ? (keptIn(stage, stage.hand?.x ?? fly.x.x, fly.x.x, fly.pillWide) - fly.x.x) * tab : 0), fly.y.x);
    Object.assign(fly.card.style, { transform: inner, opacity: Math.max(0, 1 - tab * 2.5) });
    Object.assign(fly.pill.style, { transform: inner, opacity: Math.min(1, tab * 2.5) * (isIcon ? up : 1) });
    fly.face.style.opacity = within((tab - 0.7) / 0.15); // it is whole before the other one goes, so nothing is seen through
    fly.back.style.transform = fly.shade.style.transform = surface;
    fly.back.style.opacity = Math.min(1, up * 1.5) * (1 - ends);
    fly.shade.style.opacity = up * (1 - ends);

    const bottom = mix(y - RIM * scale, 0) + high * (fly.tall + 2 * RIM); // no row is seen out of the surface
    for (const [i, one] of fly.rows.entries()) {
      const few = fly.rows.length <= FEW || i < FEW - 1 ? 1 : i === FEW - 1 ? 1 - 0.6 * up : Math.max(0, 1 - 2 * up);
      const inside = tab ? within((bottom - mix(y, 0) - (stage.row + GAP + one.top + one.tall * 0.7) * mix(scale, 1)) / 10) : 1;
      one.node.style.opacity = few * inside;
    }
    if (fly.lands && [fly.x, fly.y, fly.scale, fly.tab, fly.up].every(({ still }) => still) && sides.areStill()) {
      flies.delete(fly);
      fly.node.remove();
      stage.lay();
    }
  };

  const leftOf = (side) => (side === "left" ? 0 : innerWidth - sides.wideOf(side)) + stage.sides[side].beside;

  /** Where it lands, which can be moving too. */
  function landing({ id }) {
    const part = stage.partOf(id);
    if (!part) return undefined;
    const side = stage.sides[part.side];
    return { x: leftOf(part.side) + (part.ids.length > 1 ? part.tabs[id] ?? 0 : 0), y: side.top + part.y.to - (side.roll ? side.roll.to : side.at) };
  }

  // ─── Taking it ────────────────────────────────────────────────────────────────────────────────

  function boxOf(part, id) {
    const isTab = part.ids.length > 1;
    const node = isTab ? [...part.head.querySelectorAll(".part-tab")].find((tab) => tab.of === id) : part.head;
    const { left: x, top: y } = node.getBoundingClientRect();
    return { x, y, isTab, wide: part.head.offsetWidth };
  }

  function lift(id, x, y) {
    const part = stage.partOf(id);
    if (!part) return;
    const box = boxOf(part, id);
    const fly = newFly(id, { ...box, scale: part.press.x, grab: { x: x - box.x, y: y - box.y } });
    part.press.go(1, { now: true });
    part.node.classList.remove("pressed");
    take(fly, x, y);
  }

  function take(fly, x, y) {
    const { ids, tabs } = stage.partOf(fly.id);
    const indent = ids.length > 1 ? tabs[fly.id] ?? 0 : 0; // a tab is to the right already
    on.taken();
    parts.take(fly.id);
    const from = parts.carried().to;
    fly.isCarried = true;
    fly.lands = false;
    fly.past = [{ x, y, at: performance.now() }];
    stage.hand = { fly, from, to: from, x, y, off: { x: x - fly.x.x, y: y - fly.y.x }, over: from.side, slowFor: 0, indent };
    fly.scale.go(CARRIED, { response: 0.3, now: isCalm() });
    fly.up.go(1, { response: 0.3, now: isCalm() });
    fly.tab.go(from.join ? 1 : 0);
    root.classList.add("carries");
    on.draw();
  }

  /** Before it lands it goes on from where it is. */
  function catchAgain(fly, { clientX: x, clientY: y, pointerType }) {
    grip.hold({ isTouch: pointerType !== "mouse" });
    fly.grab = { x: x - fly.x.x, y: y - fly.y.x };
    take(fly, x, y);
  }

  // ─── Where it would go ────────────────────────────────────────────────────────────────────────

  stage.before.push((seconds) => {
    const { hand } = stage;
    if (!hand) return;
    if (!parts.carried()) return drop(false); // its plugin went off
    const { fly } = hand;
    const open = [...document.querySelectorAll("ui-drawer-viewport:popover-open")];
    if (open.some((one) => !drawers.includes(one))) raise(fly.node);
    drawers = open;
    fly.x.go(hand.x - hand.off.x, { now: true });
    fly.y.go(hand.y - hand.off.y, { now: true });
    if (hand.over) roll(stage.sides[hand.over], hand.y, seconds);
    const speed = speedOf(fly.past);
    hand.slowFor = Math.hypot(speed.x, speed.y) < SLOW.speed ? hand.slowFor + seconds : 0;
    const to = choose(hand, fly.y.x + stage.row / 2, hand.slowFor > SLOW.seconds);
    const isNew = to && !same(to, hand.to);
    if (to) hand.to = to;
    const isTogether = hand.to.join && hand.over ? 1 : 0; // away from the sidebars it is the whole part, also if it was a tab
    if (fly.tab.to !== isTogether) fly.tab.go(isTogether, { response: TOGETHER, now: isCalm() });
    if (isNew) {
      if (hand.over) shape(fly, Boolean(to.favors));
      parts.aim(to);
      on.draw();
    }
    const { titled, rows = [] } = stage.partOf(fly.id)?.group ?? {};
    if (!hand.to.join && (titled !== fly.titled || rows.length > 0 !== fly.isFull)) Object.assign(fly, dress(fly.id, fly)); // also when its rows come after it was taken
    unmark();
    if (hand.over && hand.to.favors) {
      const all = favoriteRows(stage);
      markIn(all, all.find(({ row }) => row.channel === hand.to.before));
    }
    sides.carry({ x: hand.x, side: hand.to.side });
    const isAway = !hand.over;
    if (isAway === Boolean(hand.isAway)) return;
    hand.isAway = isAway;
    if (hand.to.join) for (const { coming, head } of stage.parts) if (coming) fade(head.querySelector(".coming"), isAway ? 0.6 : 0, isAway ? 0 : 0.6);
  });

  function roll({ scroller, top, room, tall, at }, y, seconds) {
    const by = rollOf(y, top, room, seconds);
    if (by) scroller.scrollTop = within(at + by, 0, Math.max(0, tall - room));
  }

  function choose({ x, over, from, to }, middle, isSlow) {
    const { hand } = stage;
    const isIn = (side) => {
      const away = side === "left" ? x : innerWidth - x;
      const wide = sides.wideOf(side);
      const [enters, leaves] = sides.isDrawer(side) ? (from.side === side ? [wide - 40, wide + 30] : [64, 130]) : stage.inSide(side).length ? [wide + 40, wide + 90] : [wide - 54, wide + 40];
      return away < (over === side ? leaves : enters);
    };
    hand.over = ["right", "left"].find(isIn);
    if (!hand.over) return from;
    const side = hand.over;
    const spot = spotIn(side, middle);
    if (same(spot, to)) return spot;
    if (to.side === side && [-STAYS, STAYS].some((by) => same(spotIn(side, middle + by), to))) return undefined;
    if (spot.join && !spot.favors && !isSlow) return to.side === side ? undefined : { ...spot, join: false };
    return spot;
  }

  /**
   * It goes to the nearest place of the ones that there are without it, and where the links end it is one of them until it is nearer to where a list would be. Only what has a list takes others as its tabs, when what is carried is on the line of its title and to its right,
   * and a hand that goes straight up or down never makes one. Of Favorites all but the half of its title is with it, for a wiki, which is a favorite there. Both are where they are seen, which has the place that was made for what is carried.
   */
  function spotIn(side, middle) {
    const { hand: { fly, from, to, indent }, row } = stage;
    const { id } = fly;
    const { top: over, at } = stage.sides[side];
    const y = middle - over + at;
    const rest = stage.inSide(side).filter(({ ids }) => ids.some((one) => one !== id));
    const links = side === "left" ? rest.filter(({ group }) => !group.titled).length : -1;
    const isLast = (i, bottom) => i === links && y < bottom + (i ? GAP + AIR + row : to.link ? AIR + row : row) / 2; // where the row in the hand goes past the divider, which is under its place while it is a link
    let top = 0;
    for (const [i, part] of rest.entries()) {
      const before = rest[i - 1];
      if (isLast(i, top)) return { side, i, link: true };
      const over = { side, i, link: i < links };
      top += before ? part.group.titled || before.group.titled ? AIR : GAP : 0;
      const size = stage.sizeOf(part);
      const seen = part.y.to;
      const half = top + (size + row) / 2;
      if (part.ids.includes("favorites") && parts.favors(id)) {
        if (y < seen + row / 2) return over;
        if (y < seen + size + (size > row ? 0 : row / 4)) return { ...over, join: true, favors: true, before: nextTo(favoriteRows(stage), middle)?.row.favorite ?? null };
      } else if (over.link || !parts.joins(id, part.ids)) {
        if (y < half) return over;
      } else {
        const isWith = to.join && !to.favors && to.side === side && to.i === i;
        const isAside = (isWith && same(to, from)) || fly.x.x - indent - leftOf(side) >= (isWith ? ASIDE.stays : ASIDE.joins);
        const [start, end] = isWith ? [top, top + (to.up ?? 0) + row] : [seen + row * 0.15, seen + row * 0.85];
        if (isAside && y >= start && y < end) return { ...over, join: true, up: isWith ? Math.min(to.up ?? 0, Math.max(0, y - top - row / 2)) : seen - top }; // how much its title goes up, away from the hand, when the place of what is carried closes, until the hand goes up to it
        const isBelow = seen > top; // the place of what is carried is over it. If not, a hand beside its rows would push away the title that it goes to
        if (y < (!isAside ? Math.max(half, seen + row / 2) : isBelow ? Math.max(half, end) : start)) return over;
      }
      top += size;
    }
    return { side, i: rest.length, link: isLast(rest.length, top) };
  }

  // ─── Leaving it ───────────────────────────────────────────────────────────────────────────────

  function drop(isLeft) {
    const { hand } = stage;
    const { fly, from } = hand;
    const speed = speedOf(fly.past);
    const isThrown = isLeft && Math.hypot(speed.x, speed.y) > THROW;
    const to = isLeft ? hand.to : from;
    stage.hand = undefined;
    root.classList.remove("carries");
    unmark();
    fly.lands = true;
    const how = isThrown ? THROWN : MOVE;
    fly.x.go(fly.x.x, { ...how, speed: isLeft ? speed.x : 0 });
    fly.y.go(fly.y.x, { ...how, speed: isLeft ? speed.y : 0 });
    fly.scale.go(1);
    fly.up.go(0);
    fly.tab.go(to.join ? 1 : 0, { response: TOGETHER });
    if (isCalm() || to.favors) { // a wiki is a row there, and not a part where what the hand had can land
      flies.delete(fly);
      fade(fly.node, 1, 0, { gone: true });
    }
    if (parts.carried()) {
      parts.aim(to);
      parts.leave(same(to, from));
    }
    sides.leave(to.side);
    on.draw();
    if (isCalm()) {
      const part = stage.partOf(fly.id);
      if (part) fade(part.ids.length > 1 ? [...part.head.querySelectorAll(".part-tab")].find((tab) => tab.of === fly.id) : part.node, 0, 1);
    }
    if (!to.favors) stage.reveal(fly.id);
  }

  // ─── What the mouse and the finger do ─────────────────────────────────────────────────────────

  const grip = createGrip({
    isCarrying: () => Boolean(stage.hand),
    hasMenu: () => phone.matches,
    find(target) {
      const head = target.closest?.(".part-top");
      if (!head || head.closest(".fly") || target.closest(".part-more")) return undefined;
      const { holds: part } = head.closest(".part-of");
      return { part, id: target.closest(".part-tab")?.of ?? part.group.front };
    },
    pressed({ part, x, y }) {
      const { left, top } = part.inside.getBoundingClientRect();
      part.inside.style.transformOrigin = `${x - left}px ${y - top}px`;
      if (!isCalm()) part.press.go(PRESSED, { response: 0.18 });
      part.node.classList.add("pressed");
      stage.wake();
    },
    released({ part }) {
      part?.press.go(1, { response: 0.3 });
      part?.node.classList.remove("pressed");
      stage.wake();
    },
    lift: ({ id, x, y }) => lift(id, x, y),
    move(x, y) {
      const { past } = stage.hand.fly;
      Object.assign(stage.hand, { x, y });
      past.push({ x, y, at: performance.now() });
      if (past.length > 60) past.shift();
    },
    drop,
  });
  stage.touched = ({ cancelable }) => { if (!cancelable && !stage.hand) grip.letGo(); }; // it stops a list that still goes, and the browser keeps that finger for the scroll

  return {
    /** Sends to its new place a part that a menu moves, from where it is seen now. */
    send(id) {
      const part = stage.partOf(id);
      const isSeen = part && stage.sides[part.side].isSeen;
      if (!isSeen || isCalm() || [...flies].some((one) => one.id === id)) return;
      const fly = newFly(id, { ...boxOf(part, id), grab: { x: 20, y: stage.row / 2 } });
      fly.lands = true;
      fly.up.go(0.4, { now: true });
      fly.up.go(0);
    },
    /** What was sent is a tab now, or not anymore. */
    settle() {
      for (const fly of flies) if (fly.lands) {
        const isTab = Number((stage.partOf(fly.id)?.ids.length ?? 1) > 1);
        if (fly.tab.to !== isTab) fly.tab.go(isTab, { response: TOGETHER });
      }
    },
  };
}
