/** The places that notify the person and are further down in the left sidebar of a phone: a stack of cards over the foot of the list, the last one in front. As the list scrolls, each one comes out from behind and goes to its row. */
import { element, hide, say } from "./element.js";
import { arrow } from "./icon.js";
import { keep } from "./keep.js";
import { isCalm } from "./motion.js";
import { phone } from "./phone.js";
import { Spring, moveOf, within } from "./spring.js";

const WAY = 150; // pixels of the scroll in which a card goes to its row
const LEAST = 0.2; // seconds that it takes, or with a fast finger nobody would see it
const BELOW = 8; // pixels under the stack, as in sidebar.css
const between = (from, to, part) => from + (to - from) * part;
const topOf = (node, list) => node === list ? 0 : node.offsetTop + topOf(node.offsetParent, list); // where it will be, also while its part moves

/** @param {{ nav: HTMLElement, stage: any, rows: any }} options `rows` is what createRows() gives */
export function createStack({ nav, stage, rows }) {
  const { scroller, list } = stage.sides.left;
  const count = element("span");
  const more = element("span", "stack-more", count, arrow(16));
  const cards = element("div");
  const node = Object.assign(element("div", "stack", element("div", "stack-dim"), cards), { ariaHidden: "true" }); // who listens to the page has the rows
  const fan = new Spring(0, 0.002); // 1 when it is open
  let low = []; // each row with its card, in the order of the list
  let edge = Infinity; // where the first row that waits is: the ones that the fan opened with, until it is closed
  let waits = 0;
  let isOpen = false;
  let frame;
  let last;

  scroller.prepend(node);

  /** Puts each card where it is after some seconds. @returns {boolean} whether something still moves */
  function step(seconds) {
    const { clientHeight: room, scrollHeight, scrollTop } = scroller;
    const { row } = stage;
    const foot = room - BELOW - row; // the top of the one in front
    let isOn = false;
    for (const one of low) {
      const up = foot - one.top + scrollTop;
      const to = Math.min(WAY, up + scrollHeight - room - scrollTop - 1); // the last ones of the list have less way, because it ends before
      const from = Math.min(0, to - 60);
      const goes = within((up - from) / (to - from));
      one.goes = isCalm() ? Math.round(goes) : goes;
      one.card.at = one.card.at === undefined || isCalm() ? one.goes : one.card.at + within(one.goes - one.card.at, -seconds / LEAST, seconds / LEAST);
      isOn ||= one.card.at !== one.goes;
    }
    if (!isOpen && !fan.x) edge = low.find(({ goes }) => goes < 0.5)?.top ?? Infinity;
    waits = low.filter(({ top }) => top >= edge).length;
    isOpen &&= waits > 1;
    fan.go(Number(isOpen), { response: 0.26, now: isCalm() });
    isOn = fan.step(seconds) || isOn;

    const open = within(fan.x);
    const apart = Math.min(row + 6, (foot - BELOW) / Math.max(1, waits - 1));
    let on = 0;
    for (const [i, { card, row: own, top, goes }] of low.entries()) {
      const deep = low.length - 1 - i;
      const isWaiting = top >= edge;
      const out = card.at ** 2 * (3 - 2 * card.at);
      const gone = isWaiting ? out * (1 - open) : between(out, 1, open);
      const y = between(foot - Math.min(deep, 2.5) * BELOW, foot - deep * apart, open);
      on = Math.max(on, 1 - gone);
      card.style.visibility = gone === 1 ? "hidden" : "";
      own.style.opacity = gone === 1 ? "" : 0;
      card.style.transform = moveOf(0, between(y, within(top - scrollTop, -row, foot), gone), 1 - 0.05 * Math.min(deep, 3) * (1 - open) * (1 - gone));
      card.style.opacity = between(within(3 - deep), 1, Math.max(open, within(gone * 4)));
      card.style.setProperty("--skin", Math.max(1 - within(goes * 2 - 1), isWaiting ? open : 0)); // what the scroll says, also when the card comes later
      if (!deep) more.style.opacity = (1 - open) * (1 - within(gone * 4));
    }
    hide(more, waits < 2);
    if (waits > 1) say(count, `${waits - 1} more`);
    node.style.setProperty("--room", `${room}px`);
    node.style.setProperty("--on", on);
    node.classList.toggle("open", isOpen);
    scroller.classList.toggle("stacked", waits > 0);
    return isOn;
  }

  /** Apart from the frames of the stage, which give all the parts their style again, and that would be at each scroll. */
  function tick(time) {
    const isOn = step(within((time - last) / 1000, 0, 0.032));
    last = time;
    frame = isOn ? requestAnimationFrame(tick) : undefined;
  }
  function wake() {
    if (frame) return;
    last = performance.now() - 16;
    tick(performance.now());
  }
  function turn(is) {
    isOpen = is;
    wake();
  }

  /** After the rows are drawn. */
  function update() {
    for (const { row } of low) row.style.opacity = "";
    const found = phone.matches && scroller.clientHeight ? [...list.querySelectorAll(".part-of:not(.leaves) .row.channel")].filter(({ row }) => row.notifies) : [];
    keep(cards, found, {
      key: ({ row }) => row.id, make: ({ row }) => rows.make(row),
      update(card, { row }) {
        rows.update(card, row, { open: false, chosen: false, held: false });
        for (const one of card.querySelectorAll("button")) one.tabIndex = -1;
      },
    });
    low = found.map((row, i) => ({ row, card: cards.children[i], top: topOf(row, list) }));
    cards.lastChild?.append(more);
    hide(node, !low.length);
    wake();
  }

  scroller.addEventListener("scroll", () => turn(false), { passive: true });
  nav.addEventListener("click", (event) => {
    const card = event.target.closest(".stack .row");
    if (isOpen ? card : !card || waits < 2 || low.find((one) => one.card === card).top < edge) return;
    if (scroller.contains(event.target)) event.stopPropagation(); // it is not for what is under it
    turn(!isOpen);
  }, { capture: true });
  addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !isOpen) return;
    event.stopImmediatePropagation(); // the sidebar stays
    turn(false);
  }, { capture: true });
  const sizes = new ResizeObserver(() => { // its drawer opened or closed, or the list is another: all is in its place at once
    isOpen = false;
    fan.go(0, { now: true });
    for (const { card } of low) card.at = undefined;
    update();
  });
  for (const one of [scroller, list]) sizes.observe(one); // the list gets its height some frames after its drawer opens

  return { update };
}
