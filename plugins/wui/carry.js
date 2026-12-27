/** A card of a board goes to another column with the mouse, or with a finger that holds it first. It follows the hand, and goes to its place when it is let go. */
const MOVED = 5; // px that a hand moves in a click
const HOLD = 300; // ms that a finger stays on a card to take it, because before that it moves the board
const SLOP = 8; // px that it can move meanwhile
const EDGE = 48; // px at the sides of the board, where it goes on to the other columns
const STEP = 12; // px in each frame there
const LANDS = { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const frame = () => new Promise(requestAnimationFrame);

/**
 * @param {HTMLElement} board what scrolls
 * @param {(id: any, to: number) => void} move `to` is the number of the column
 */
export function createCarry(board, move) {
  let hand; // where it took a card, and where it is
  let ghost; // the card that follows it, over all of the page
  let landing;
  let holding;
  let carried = false; // so its click does not open it

  const columns = () => [...board.querySelectorAll(".board > section")];
  const under = () => Math.max(0, columns().findLastIndex((one) => one.getBoundingClientRect().left <= hand.x));
  const isOut = () => hand.y < board.getBoundingClientRect().top;

  function follow() {
    if (!ghost) return;
    const { left, right } = board.getBoundingClientRect();
    board.scrollLeft += hand.x < left + EDGE ? -STEP : hand.x > right - EDGE ? STEP : 0;
    ghost.style.transform = `translate(${hand.x - hand.from.x}px, ${hand.y - hand.from.y}px) rotate(1.5deg)`;
    const at = isOut() ? undefined : under();
    for (const [i, one] of columns().entries()) one.classList.toggle("over", i === at);
    requestAnimationFrame(follow);
  }

  function lift() {
    clearTimeout(holding);
    landing?.finish();
    const { left, top, width } = hand.card.getBoundingClientRect();
    ghost = Object.assign(hand.card.cloneNode(true), { stop: hand.card.stop });
    ghost.classList.add("carried");
    Object.assign(ghost.style, { left: `${left}px`, top: `${top}px`, width: `${width}px` });
    document.body.append(ghost);
    hand.card.classList.add("taken");
    board.classList.add("carrying");
    board.setPointerCapture(hand.id);
    carried = true;
    follow();
  }

  async function land(to) {
    const [{ card: taken }, node] = [hand, ghost];
    ghost = hand = undefined;
    board.classList.remove("carrying");
    for (const one of columns()) one.classList.remove("over");
    if (to !== undefined) move(node.stop, to);
    await frame(); // it is drawn in its new place
    await frame();
    taken.classList.remove("taken");
    const card = [...board.querySelectorAll(".task-card")].find(({ stop }) => stop === node.stop); // another node in another column
    if (card && !calm.matches) {
      card.classList.add("taken");
      const there = card.getBoundingClientRect();
      landing = node.animate([{ transform: node.style.transform }, { transform: `translate(${there.left - parseFloat(node.style.left)}px, ${there.top - parseFloat(node.style.top)}px)` }], LANDS);
      await landing.finished.catch(() => {});
      landing = undefined;
    }
    node.remove();
    card?.classList.remove("taken");
  }

  function drop(to) {
    clearTimeout(holding);
    if (ghost) land(to);
    hand = undefined;
  }

  board.addEventListener("pointerdown", ({ button, isPrimary, pointerType, pointerId: id, target, clientX: x, clientY: y }) => {
    if (ghost || !isPrimary) return;
    carried = false;
    const card = target.closest(".moves .task-card");
    if (button || !card) return;
    hand = { id, card, from: { x, y }, x, y, holds: pointerType !== "mouse" };
    if (hand.holds) holding = setTimeout(lift, HOLD);
  });
  board.addEventListener("pointermove", ({ pointerId, clientX: x, clientY: y, buttons }) => {
    if (pointerId !== hand?.id) return;
    if (!buttons) return drop();
    Object.assign(hand, { x, y });
    const far = Math.hypot(x - hand.from.x, y - hand.from.y);
    if (ghost || far < (hand.holds ? SLOP : MOVED)) return;
    if (hand.holds) drop();
    else lift();
  });
  board.addEventListener("pointerup", ({ pointerId }) => { if (pointerId === hand?.id) drop(isOut() ? undefined : under()); });
  board.addEventListener("pointercancel", ({ pointerId }) => { if (pointerId === hand?.id) drop(); });
  board.addEventListener("touchmove", (event) => { if (ghost) event.preventDefault(); }, { passive: false }); // or the browser would scroll with it
  board.addEventListener("contextmenu", (event) => { if (hand?.holds) event.preventDefault(); });
  board.addEventListener("click", (event) => {
    if (!carried || !event.detail) return; // the keys give one without a mouse
    carried = false;
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true });
  addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !ghost) return;
    event.preventDefault();
    event.stopPropagation();
    drop();
  }, { capture: true });
}
