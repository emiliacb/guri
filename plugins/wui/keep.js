/** What draws only what changed, so an open menu, a field with something written or a selected text are still there after an event. */

/** Whether a part of a node has something else to show than the last time. */
export function isNew(node, part, value) {
  const now = JSON.stringify(value);
  node.drawn ??= {};
  if (node.drawn[part] === now) return false;
  node.drawn[part] = now;
  return true;
}

/**
 * Leaves in a node one child for each item, in their order. An item has the same child as long as it has the same key, even if it goes to another place.
 * @param {Element} parent only this puts things in it
 * @param {any[]} items
 * @param {{ key: (item: any) => any, make: (item: any) => Element, update?: (child: any, item: any) => void }} how
 */
export function keep(parent, items, { key, make, update = () => {} }) {
  const known = parent.kept ?? new Map();
  const kept = new Map(items.map((item) => [key(item), item]));
  for (const [id, child] of known) if (!kept.has(id)) child.remove();

  let at = parent.firstElementChild;
  for (const [id, item] of kept) {
    const child = known.get(id) ?? make(item);
    kept.set(id, child);
    update(child, item);
    if (child !== at && child === at?.nextElementSibling) at = child; // the one that left its place moves, and not all the others: moving a field takes the keys from it
    if (child === at) at = at.nextElementSibling;
    else parent.insertBefore(child, at);
  }
  parent.kept = kept;
}
