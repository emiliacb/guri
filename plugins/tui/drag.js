/** What the mouse takes: a row of the left sidebar to another place, or over the title of the private conversations to pin it, and the card of a board to a column. */
import { HOLD_MS } from "guri/ui";

/** The place that a card would have in a column, among the others: the one of the card that it is `at`, or the one `after` it. */
export function placeIn(cards, { id, at = Infinity, after = false }) {
  const from = cards.findIndex((one) => one.id === id);
  const isAbove = from >= 0 && from <= at; // the ones after it go up when it leaves
  return Math.min(after && !isAbove ? at + 1 : at, cards.length - (from >= 0 ? 1 : 0));
}

/** @param {{ navigation: any, redraw: () => void }} options */
export function createDrag({ navigation, redraw }) {
  let dragged; // with the one that it is `over`
  let hold; // while it is over the title, and whether it was there enough to be one that `pins`

  function holdOver(isOver) {
    if (isOver === Boolean(hold)) return;
    clearTimeout(hold?.timer);
    hold = isOver ? { timer: setTimeout(() => { hold.pins = true; redraw(); }, HOLD_MS) } : undefined;
  }

  return {
    /** What a side, or the center, has to draw of it. */
    in: (where) => dragged?.where === where ? { ...dragged, hold } : undefined,
    /** @param {any} taken what the mouse took @param {any} below what it is over now @param {boolean} isTitle whether that is the title */
    move(taken, below, isTitle) {
      const over = below?.where === taken.where ? below.index : undefined;
      if (dragged || below?.id !== taken.id) dragged = { ...taken, over, at: below?.at, after: below?.after, places: taken.where === "center" && over !== undefined && navigation.center.takesPlace(taken.id, over) };
      holdOver(Boolean(taken.pins && isTitle));
    },
    /** @returns {boolean} whether there was one */
    cancel() {
      const was = Boolean(dragged);
      dragged = undefined;
      holdOver(false);
      return was;
    },
    /** The row goes in the place of the one where it was left, and that one makes room for it. A card goes to that column, and to that place if it takes one. @returns {boolean} whether there was one */
    drop() {
      const { where, id, index, over = index, places } = dragged ?? {};
      const at = places ? placeIn(navigation.center.shown().columns[over].cards, dragged) : undefined;
      const pins = hold?.pins;
      if (!this.cancel()) return false;
      if (pins) navigation.click(where, id, { pins });
      else if (where === "center") (places || over !== index) && navigation.center.move(id, over, at);
      else if (over !== index) navigation.click(where, id, { index: over > index ? over + 1 : over });
      return true;
    },
  };
}
