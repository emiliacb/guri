/** What scrolls to the side also goes with the mouse: it follows it, and goes on a little when it is let go. */
const SCROLLS = ".agents, .of-board, .bar";
const CLICK = 5; // px that a hand moves in a click
const REST = 100; // ms still before it is let go, after which it does not go on
const GLIDE = 200; // ms in which the speed goes down to a third
const calm = matchMedia("(prefers-reduced-motion: reduce)");

let box;
let at; // where the mouse was, and when
let speed = 0; // px in a ms
let moved = false;
let frame;

const boxOf = ({ target }) => {
  const found = target.closest?.(".moves .task-card") ? undefined : target.closest?.(SCROLLS); // carry.js has the cards
  return found?.scrollWidth > found?.clientWidth ? found : undefined;
};

function glide(node, left, before = performance.now()) {
  frame = requestAnimationFrame((now) => {
    const time = Math.max(0, now - before);
    left += speed * time;
    speed *= Math.exp(-time / GLIDE);
    node.scrollLeft = left;
    if (Math.abs(speed) > 0.02) glide(node, left, now);
  });
}

function release() {
  box?.classList.remove("dragging");
  box = undefined;
}

addEventListener("pointerover", (event) => {
  if (event.pointerType === "mouse") event.target.closest?.(SCROLLS)?.classList.toggle("draggable", Boolean(boxOf(event)));
});
addEventListener("pointerdown", (event) => {
  cancelAnimationFrame(frame);
  moved = false;
  release();
  if (event.pointerType !== "mouse" || event.button || event.ctrlKey) return;
  box = boxOf(event);
  speed = 0;
  at = { x: event.clientX, from: event.clientX, left: box?.scrollLeft, time: event.timeStamp };
}, { capture: true });
addEventListener("pointermove", ({ clientX: x, timeStamp: time, pointerId, buttons }) => {
  if (!box) return;
  if (!buttons) return release();
  if (!moved && Math.abs(x - at.from) < CLICK) return;
  if (!moved) {
    moved = true;
    box.setPointerCapture(pointerId);
    box.classList.add("dragging");
  }
  speed = 0.7 * (at.x - x) / Math.max(1, time - at.time) + 0.3 * speed;
  box.scrollLeft = at.left + at.from - x;
  Object.assign(at, { x, time });
});
addEventListener("pointerup", ({ timeStamp }) => {
  if (box && moved && !calm.matches && timeStamp - at.time < REST) glide(box, box.scrollLeft);
  release();
});
addEventListener("pointercancel", release);
addEventListener("wheel", () => cancelAnimationFrame(frame), { passive: true });
addEventListener("dragstart", (event) => { if (box) event.preventDefault(); });
addEventListener("click", (event) => { // the button where it began, or the box, gets one after a drag
  if (!moved || !event.detail) return; // the keys give one without a mouse
  moved = false;
  event.preventDefault();
  event.stopPropagation();
}, { capture: true });
