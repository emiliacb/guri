/** What draws only what changed, so an open menu, a field with something written or a selected text are still there after an event. */
import { glide } from "./motion.js";

let marks; // what isNew() wrote in the part that is drawn now

/** Whether a part of a node has something else to show than the last time. */
export function isNew(node, part, value) {
  const now = JSON.stringify(value);
  node.drawn ??= {};
  if (node.drawn[part] === now) return false;
  node.drawn[part] = now;
  marks?.push([node, part]);
  return true;
}

/** Draws one part of the page, as app.part() does. If it throws it is still to be drawn, and the next time tries again. */
export function drawPart(app, where, draw, instead) {
  const [before, mine] = [marks, []];
  marks = mine;
  app.part(where, () => {
    try { draw(); } catch (error) {
      for (const [node, part] of mine) delete node.drawn[part];
      throw error;
    } finally { marks = before; }
  }, instead);
}

/**
 * Leaves in a node one child for each item, in their order. An item has the same child as long as it has the same key, even if it goes to another place.
 * @param {Element} parent only this puts things in it
 * @param {any[]} items
 * @param {{ key: (item: any) => any, make: (item: any) => Element, update?: (child: any, item: any) => void, moves?: boolean, lasts?: number }} how `moves` is whether the children go to their new place, and not when it is another list, and `lasts` how long they take
 */
export function keep(parent, items, { key, make, update = () => {}, moves = false, lasts }) {
  const known = parent.kept ?? new Map();
  const kept = new Map(items.map((item) => [key(item), item]));
  const order = [...known.keys()];
  const go = moves && parent.checkVisibility() && (order.length !== kept.size || [...kept.keys()].some((id, i) => id !== order[i])) ? glide(known, lasts) : undefined;
  parent.kept = known; // up to date at each step: what fails in the middle is not made twice
  for (const [id, child] of known) {
    if (kept.has(id)) continue;
    child.remove();
    known.delete(id);
  }

  let at = parent.firstElementChild;
  for (const [id, item] of kept) {
    const child = known.get(id) ?? make(item);
    kept.set(id, child);
    known.set(id, child);
    update(child, item);
    if (child !== at && child === at?.nextElementSibling) at = child; // the one that left its place moves, and not all the others: moving a field takes the keys from it
    if (child === at) at = at.nextElementSibling;
    else parent.insertBefore(child, at);
  }
  parent.kept = kept;
  go?.(kept);
}
