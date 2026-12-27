/** Which of the channels inside another one are seen in the sidebar, so one with many does not push the others away. The browser loads this file too. */

export const SEEN = 5; // of each channel

/** Whether a name is the one of a channel, or of something inside it. */
export const isWithin = (name, channel) => `${name}/`.startsWith(`${channel}/`);

/** What was put away, with all that is inside, but not the way to the one that is open. */
export function inArchive(places, isOpen) {
  const away = places.filter(({ task }) => task?.state === "archived");
  return places.filter((one) => !isOpen(one) && away.some(({ name }) => isWithin(one.name, name)));
}

/**
 * The first ones of each channel, in their order. The ones that `mustSee` says are always there, in the place of the last ones, or as many as they are.
 * @param {any[]} items each one with the id of its `parent`
 * @param {{ isOpen: (item: any) => boolean, mustSee: (item: any) => boolean, most: (parent: any) => number }} options
 * @returns {{ seen: any[], hidden: Map<any, { count: number, isShort: boolean }> }} `hidden` has how many there are inside each channel where not all are seen, and whether that is because they are too many
 */
export function fewer(items, { isOpen, mustSee, most }) {
  const away = new Set(inArchive(items, isOpen));
  const hidden = new Map();
  const seen = [...Map.groupBy(items, ({ parent }) => parent)].flatMap(([parent, all]) => {
    if (parent === undefined) return all;
    const live = all.filter((one) => !away.has(one));
    const must = live.filter(mustSee);
    const first = new Set([...must, ...live.filter((one) => !must.includes(one)).slice(0, Math.max(0, most(parent) - must.length))]);
    if (first.size < all.length) hidden.set(parent, { count: all.length, isShort: first.size < live.length });
    return live.filter((one) => first.has(one));
  });
  return { seen, hidden };
}
