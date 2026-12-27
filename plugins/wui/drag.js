/** What scrolls to the side also goes with the mouse: it follows it, and goes on a little when it is let go. The mouse selects the text of a table or a code, so they only go from where they have none. */
const READ = ".wide";
const SCROLLS = `.agents, .of-board, .bar, .fits, .dialog code, ${READ}`;
const NEAR = { x: 6, y: 3 }; // px around a letter where a selection can begin
const CLICK = 5; // px that a hand moves in a click
const REST = 100; // ms still before it is let go, after which it does not go on
const GLIDE = 200; // ms in which the speed goes down to a third
const calm = matchMedia("(prefers-reduced-motion: reduce)");

let box;
let at; // where the mouse was, and when
let speed = 0; // px in a ms
let moved = false;
let frame;

/** Whether there is a letter there. The browser says the nearest one, which can be far. */
function isText({ clientX: x, clientY: y }) {
  const { offsetNode: node, offset } = document.caretPositionFromPoint?.(x, y) ?? {};
  if (node?.nodeType !== Node.TEXT_NODE) return !document.caretPositionFromPoint;
  const around = document.createRange();
  around.setStart(node, Math.max(0, offset - 1));
  around.setEnd(node, Math.min(node.length, offset + 1));
  return [...around.getClientRects()].some(({ left, right, top, bottom }) => x > left - NEAR.x && x < right + NEAR.x && y > top - NEAR.y && y < bottom + NEAR.y);
}

const boxOf = (event) => {
  const found = event.target.closest?.(".moves .goal-card") ? undefined : event.target.closest?.(SCROLLS); // carry.js has the cards
  return found?.scrollWidth > found?.clientWidth && !(found.matches(READ) && isText(event)) ? found : undefined;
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

const mark = (event) => {
  if (event.pointerType === "mouse") event.target.closest?.(SCROLLS)?.classList.toggle("draggable", Boolean(boxOf(event)));
};
addEventListener("pointerover", mark);
addEventListener("pointerdown", (event) => {
  cancelAnimationFrame(frame);
  moved = false;
  release();
  if (event.pointerType !== "mouse" || event.button || event.ctrlKey || event.shiftKey) return;
  box = boxOf(event);
  if (box?.matches(READ)) getSelection().empty();
  speed = 0;
  at = { x: event.clientX, from: event.clientX, left: box?.scrollLeft, time: event.timeStamp };
}, { capture: true });
addEventListener("mousedown", (event) => { if (box?.matches(READ)) event.preventDefault(); }, { capture: true }); // or it would select what the mouse goes over
addEventListener("pointermove", (event) => {
  const { clientX: x, timeStamp: time, pointerId, buttons } = event;
  if (!buttons && event.target.closest?.(READ)) mark(event);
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
