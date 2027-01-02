/**
 * Where each part of the two sidebars is seen, and how it goes to another place: on springs, with the next ones that make room. What they have inside is drawn
 * by sidebar.js, what the mouse takes is in hand.js and border.js.
 */
import { element } from "./element.js";
import { isCalm } from "./motion.js";
import { phone } from "./phone.js";
import { FOLD, Spring, moveOf, within } from "./spring.js";

const AIR = 14; // pixels over a part with a title, and between the others only the one of the rows
const GAP = 2;
const BELOW = 12; // after the last part
const LONGEST = 0.05; // seconds of a frame, or a page that was busy would jump

/**
 * @param {object} options
 * @param {Record<string, HTMLElement>} options.navs
 * @param {() => boolean} options.byKeys what the keys do is there at once
 * @param {(part: any, group: any, coming?: string) => void} options.draw what a part has inside: its `head` and the `content` of its `body`
 * @param {(seconds: number) => boolean} options.also something else that goes with the frames. Whether it still moves
 * @param {() => void} options.still nothing moves anymore
 */
export function createStage({ navs, byKeys, draw, also, still }) {
  const sides = Object.fromEntries(Object.entries(navs).map(([where, nav]) => {
    const scroller = nav.querySelector(".list");
    const end = element("i", "parts-end"); // covers what is below the last part, which can be taller than what is seen of it
    const divider = where === "left" ? element("i", "parts-divider") : undefined;
    const list = element("div", "parts", end, ...(divider ? [divider] : []));
    const below = element("div", "below");
    scroller.append(list);
    scroller.after(below);
    return [where, { where, scroller, below, list, end, endY: new Spring(), divider, dividerY: new Spring(), tall: 0, room: 0, top: 0, at: 0, isSeen: false }];
  }));
  const root = document.documentElement;
  let asked = false; // a frame
  let last;
  let isMoving = false;

  const stage = {
    sides, parts: [], flies: new Set(), fades: new Set(), groups: [], row: 32,
    /** What is in the hand, and the border that is pulled. */
    hand: undefined, pull: undefined,
    /** What goes with each frame: hand.js and border.js put theirs. */
    before: [], fly() {}, touched() {},
    lay, place, fade, wake, reveal, sizeOf, partOf: (id) => stage.parts.find(({ ids }) => ids.includes(id)),
    inSide: (where) => stage.parts.filter(({ side }) => side === where),
  };

  // ─── The place of each one ────────────────────────────────────────────────────────────────────

  const isOf = (ids, id) => ids.includes(id);
  const airOver = (group, before) => !before ? 0 : group.titled || before.titled ? AIR : GAP;
  function sizeOf(part) { return (part.group.bare ? 0 : stage.row + (part.open ? GAP : 0)) + (part.open ? part.live ?? part.tall : 0); }

  function newPart() {
    const part = { y: new Spring(), press: new Spring(1, 0.0005), folds: new Spring(0, 0.004), shown: 0, ...newInside() };
    part.node = Object.assign(element("section", "part-of", element("i", "part-air"), part.inside), { holds: part });
    part.head.addEventListener("touchstart", (event) => stage.touched(event), { passive: false }); // with a passive one, Chrome does not say whether it scrolls
    return part;
  }

  /** Each group keeps the node that it had, or the one of a part of it, so what is in it does not begin again. */
  function match(groups) {
    const free = new Set(stage.parts);
    const found = new Map();
    const flying = new Set([...stage.flies].map(({ id }) => id));
    const isHole = ({ ids }) => ids.length === 1 && flying.has(ids[0]);
    const take = (group, check) => {
      if (found.has(group)) return;
      const part = [...free].find((one) => check(one) && !(isHole(group) && one.ids.length > 1));
      if (!part) return;
      found.set(group, part);
      free.delete(part);
    };
    for (const group of groups) take(group, ({ ids }) => ids[0] === group.ids[0]);
    for (const group of groups) take(group, ({ ids }) => ids.some((id) => isOf(group.ids, id)));
    return { free, parts: groups.map((group) => {
      const old = found.get(group);
      const part = old ?? newPart();
      return Object.assign(part, { group, ids: group.ids, isNew: old?.side !== group.side, side: group.side, isHole: isHole(group), coming: group.ids.length > 1 ? group.ids.find((id) => flying.has(id)) : undefined });
    }) };
  }

  /** In the order in which they are seen, for the keys of the browser and for who listens to the page. Not while a finger has one, which would lose it. */
  function order(parts) {
    for (const { where, list, end } of Object.values(sides)) {
      const nodes = [...list.children].filter((node) => node.holds && !node.classList.contains("leaves"));
      const wanted = parts.filter(({ side }) => side === where);
      if (wanted.every(({ node }, i) => node === nodes[i])) continue;
      const focused = list.contains(document.activeElement) ? document.activeElement : undefined;
      for (const { node, body } of wanted) {
        const at = body.scrollTop;
        list.insertBefore(node, end);
        body.scrollTop = at;
      }
      focused?.focus({ preventScroll: true }); // a node that is moved loses it
    }
  }

  function measure(part) {
    const { group } = part;
    part.full = part.content.offsetHeight;
    part.open = !group.folded && (group.rows.length > 0 || Boolean(group.note));
    part.tall = group.most && !phone.matches ? Math.min(part.full, group.most * (stage.row + GAP) - GAP) : part.full;
    const isWaiting = group.note === "…";
    part.isLoaded = Boolean(part.isWaiting) && !isWaiting;
    part.isWaiting = isWaiting && (part.isNew || part.isWaiting); // not what the person unfolds
    part.tabs = Object.fromEntries([...part.head.querySelectorAll(".part-tab:not(.leaves)")].map((tab) => [tab.of, tab.offsetLeft - tab.parentNode.scrollLeft]));
  }

  /**
   * Puts each part in its place. Only here is the page measured and the order of its nodes changed, and never in a frame.
   * @param {any[]} [groups] what navigation.sidebar() says of both sides, each one with its `side`
   * @param {{ now?: boolean, speed?: number }} [how]
   */
  function lay(groups = stage.groups, { now = byKeys(), speed } = {}) {
    stage.groups = groups;
    now ||= document.hidden; // it has no frames
    for (const side of Object.values(sides)) {
      const wasSeen = side.isSeen;
      side.room = side.scroller.clientHeight;
      side.isSeen = side.room > 0;
      side.isNow = now || !wasSeen;
      if (side.isSeen) side.top = side.scroller.getBoundingClientRect().top;
      side.beside = parseFloat(getComputedStyle(side.scroller).paddingLeft);
    }
    for (const side of Object.values(sides)) side.top ||= sides[side.where === "left" ? "right" : "left"].top; // both are as high
    stage.row = parseFloat(getComputedStyle(navs.left).getPropertyValue("--row"));
    for (const fly of stage.flies) if (fly.lands && !groups.some(({ ids }) => isOf(ids, fly.id))) { // it was hidden on its way
      stage.flies.delete(fly);
      fade(fly.node, 1, 0, { gone: true, now });
    }
    const { free, parts } = match(groups);
    for (const part of parts) {
      const { side, group } = part;
      if (part.node.parentNode !== sides[side].list) sides[side].list.insertBefore(part.node, sides[side].end);
      draw(part, group, part.coming, now);
    }
    for (const part of free) {
      if (now || part.isHole || isCalm()) part.node.remove();
      else {
        part.node.classList.add("leaves");
        fade(part.node, 1, 0, { gone: true });
      }
    }
    if (!stage.hand) order(parts);
    stage.parts = parts;
    for (const part of parts) measure(part);
    const isFirst = parts.some(({ isLoaded }) => isLoaded); // what the gateway says when the page opens is there at once
    if (isFirst) for (const side of Object.values(sides)) side.isNow = true;
    place({ speed });
    for (const part of parts) {
      part.node.style.visibility = part.isHole ? "hidden" : "";
      if (!part.isNew) continue;
      part.y.rest();
      part.folds.rest();
      if (!part.isHole && !sides[part.side].isNow) fade(part.node, 0, 1);
    }
    frame(0); // who measures the page before the next frame sees each one where it is
    wake();
  }

  /** How long this takes if something opens or closes in it. */
  function foldOf(parts) {
    const changed = parts.filter((part) => !part.isNew && part.folds.to !== (part.open ? 0 : 1));
    if (changed.some(({ open }) => !open) || parts.some(({ folding }) => folding === FOLD.close)) return FOLD.close;
    return changed.length || parts.some(({ folding }) => folding) ? FOLD.open : undefined;
  }

  /** With sums only. After a part that is pulled, all goes with the hand. */
  function place({ speed, after } = {}) {
    const lasts = foldOf(stage.parts); // what folds and all that it pushes go as one
    for (const side of Object.values(sides)) {
      let y = 0;
      let before;
      let isPast = false;
      let linksEnd = 0;
      const calm = isCalm();
      for (const [i, part] of stage.inSide(side.where).entries()) {
        part.air = airOver(part.group, before);
        const to = y + part.air;
        const was = part.y.to;
        const now = side.isNow || calm || (after !== undefined && isPast);
        part.y.go(to, { now, lasts, ...(speed !== undefined && Math.abs(to - part.y.x) >= 0.5 && { speed }) });
        if (calm && !side.isNow && !after && !part.isNew && Math.abs(was - to) > 1) fade(part.node, 0.3, 1);
        part.folds.go(part.open ? 0 : 1, { now: side.isNow || calm, lasts });
        part.folding = undefined;
        if (!after) {
          part.top = to;
          part.node.style.top = `${to}px`;
          part.node.style.zIndex = i + 1;
        }
        y = to + sizeOf(part);
        before = part.group;
        if (!part.group.titled) linksEnd = y + AIR / 2 - 1;
        isPast ||= part === after;
      }
      if (side.divider) side.dividerY.go(linksEnd, { now: side.isNow || calm, lasts });
      side.endY.go(y, { now: side.isNow || calm || (after !== undefined && isPast), lasts });
      side.tall = y + BELOW;
    }
  }

  /** Something comes or goes, a bit from the side if it has an `x`. */
  function fade(node, from, to, { x = 0, now = false, gone = false } = {}) {
    if (!node) return;
    for (const one of stage.fades) if (one.node === node) {
      from = one.spring.x;
      stage.fades.delete(one);
    }
    if (now) {
      node.style.opacity = to === 1 ? "" : to;
      if (gone) node.remove();
      return;
    }
    const spring = new Spring(from, 0.01);
    spring.go(to, { response: 0.3 });
    node.style.opacity = from;
    stage.fades.add({ node, spring, from, gone, x: isCalm() ? 0 : x });
    wake();
  }

  /** Scrolls to what was left out of what is seen of its list. */
  function reveal(id) {
    const part = stage.partOf(id);
    if (!part || stage.hand) return;
    const side = sides[part.side];
    const at = side.scroller.scrollTop;
    const y = part.y.to;
    const size = Math.min(sizeOf(part), side.room - 2 * AIR);
    const goal = Math.max(0, y < at ? y - AIR : y + size > at + side.room ? y + size + AIR - side.room : at);
    if (Math.abs(goal - at) < 1) return;
    side.roll = Object.assign(new Spring(at, 0.4), { goal });
    side.roll.go(goal, { now: side.isNow || isCalm() });
    wake();
  }
  for (const side of Object.values(sides)) {
    let kept = 0; // where the list was when its sidebar was last gone, until it is there again: the browser forgets it, and a drawer once more as it opens
    for (const event of ["wheel", "touchmove"]) side.scroller.addEventListener(event, () => { // the person takes it
      side.roll = undefined;
      kept = 0;
    }, { passive: true });
    side.scroller.addEventListener("scroll", () => { if (!kept) side.at = side.scroller.scrollTop; }, { passive: true });
    const sizes = new ResizeObserver(() => {
      if (!side.scroller.clientHeight) kept = side.at;
      else if (kept) requestAnimationFrame(() => {
        side.scroller.scrollTop ||= kept;
        if (side.scroller.scrollTop) kept = 0;
      });
    });
    for (const node of [side.scroller, side.list]) sizes.observe(node); // the list gets its height some frames after its drawer opens
  }

  // ─── The frames ───────────────────────────────────────────────────────────────────────────────

  function wake() {
    if (asked || document.hidden) return;
    asked = true;
    last = undefined;
    requestAnimationFrame(loop);
  }

  function loop(time) {
    const seconds = last === undefined ? 0 : Math.min(LONGEST, (time - last) / 1000);
    last = time;
    for (const step of stage.before) step(seconds); // they can draw, which puts all in its place with frame()
    if (frame(seconds)) requestAnimationFrame(loop);
    else {
      asked = false;
      still();
    }
  }

  function frame(seconds) {
    let isOn = Boolean(stage.hand || stage.pull);
    for (const part of stage.parts) isOn = move(part, seconds) || isOn;
    cover();
    for (const side of Object.values(sides)) {
      isOn = side.endY.step(seconds) || isOn;
      side.end.style.transform = moveOf(0, side.endY.x);
      if (side.divider) {
        isOn = side.dividerY.step(seconds) || isOn;
        side.divider.style.transform = moveOf(0, side.dividerY.x);
      }
    }
    isOn = also(seconds) || isOn;
    for (const one of stage.fades) isOn = step(one, seconds) || isOn;
    for (const fly of [...stage.flies]) {
      isOn = true;
      stage.fly(fly, seconds);
    }
    for (const side of Object.values(sides)) isOn = scroll(side, seconds, isOn) || isOn;
    if (isOn !== isMoving) {
      isMoving = isOn;
      root.classList.toggle("parts-move", isOn);
    }
    if (!isOn) for (const part of stage.parts) clip(part, true);
    return isOn;
  }

  function move(part, seconds) {
    const { node, inside, y, press, folds, turn, total } = part;
    const isOn = [y.step(seconds), press.step(seconds), folds.step(seconds)].includes(true);
    const by = y.x - part.top;
    const drawn = [by, press.x, folds.x].join();
    if (drawn !== part.drawn) {
      part.drawn = drawn;
      node.style.transform = by ? moveOf(0, by) : "";
      inside.style.transform = press.x === 1 ? "" : `scale(${press.x.toFixed(4)})`;
    }
    if (turn) {
      turn.style.opacity = folds.x > 0.02 ? folds.x : "";
      total.style.opacity = folds.x;
    }
    clip(part, false);
    return isOn;
  }

  /** While something moves, a body is as tall as the most that is seen of it and the next part goes over it. When all is still it has its own height. */
  function clip(part, isStill) {
    const { body } = part;
    const want = part.open ? part.live ?? part.tall : 0;
    const tall = isStill ? want : part.live === undefined ? Math.max(part.shown, want) : Math.max(want, part.full - body.scrollTop);
    if (part.shown === tall && !isStill) return;
    part.shown = tall;
    body.style.height = `${tall}px`;
    body.style.visibility = tall ? "" : "hidden";
    body.classList.toggle("rolls", part.open && part.tall < part.full - 1);
    if (isStill && !part.open && part.group.folded) part.empty();
  }

  /** What is between two parts hides the body of the one above, and nothing else. */
  function cover() {
    for (const { where } of Object.values(sides)) {
      let above;
      for (const part of stage.inSide(where)) {
        const room = above ? within(part.y.x - above.y.x - sizeOf(above), 0, AIR) : 0;
        if (room !== part.covers) part.node.firstChild.style.transform = `scaleY(${(part.covers = room) / AIR})`;
        above = part;
      }
    }
  }

  function step(one, seconds) {
    const { node, spring, from, gone, x } = one;
    const isOn = spring.step(seconds);
    node.style.opacity = spring.x.toFixed(3);
    if (x) node.style.transform = moveOf(x * (spring.to - spring.x) / (Math.abs(spring.to - from) || 1), 0);
    if (isOn) return true;
    stage.fades.delete(one);
    if (x) node.style.transform = "";
    if (spring.to === 1) node.style.opacity = "";
    if (gone) node.remove();
    return false;
  }

  /** A list that gets shorter does not take what is seen with it at once. */
  function scroll(side, seconds, isOn) {
    const { scroller, list } = side;
    const isHeld = Boolean(stage.hand || stage.pull);
    const most = Math.max(0, side.tall - side.room);
    if (isHeld) side.roll = undefined;
    else if (!side.roll && side.most !== most && scroller.scrollTop > most + 0.5) side.roll = new Spring(scroller.scrollTop, 0.4);
    if (!isHeld) side.most = most;
    let goes = false;
    if (side.roll) {
      side.roll.to = Math.min(most, side.roll.goal ?? most);
      goes = side.roll.step(seconds);
      scroller.scrollTop = side.at = side.roll.x;
      if (!goes) side.roll = undefined;
    }
    const { part } = stage.pull ?? {};
    const spare = part?.side === side.where ? part.full - (part.live ?? part.tall) + 60 : 0;
    const tall = isOn || goes ? Math.max(side.drawnTall ?? 0, side.tall + spare) : side.tall;
    if (tall !== side.drawnTall) list.style.height = `${side.drawnTall = tall}px`;
    return goes;
  }

  addEventListener("resize", () => lay(undefined, { now: true }));
  return stage;
}

/** What a part is made of, in its sidebar and in the hand. */
export function newInside() {
  const [content, head] = [element("div", "part-content"), element("div", "part-top")];
  const body = element("div", "part-body", content);
  return { head, body, content, inside: element("div", "part-in", head, body) };
}
