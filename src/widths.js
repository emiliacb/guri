/** How wide the sidebars are, in what each screen counts: pixels, or columns in a terminal. The browser loads this file too, so it cannot use anything of Bun. */

/**
 * What the person asked for, as much as it fits. On a small screen the conversation keeps its `center`, the right one gives its place first, and what was asked for is not forgotten.
 * @typedef {{ least: number, first: number, most: number }} Limits
 * @param {{ left: Limits, right: Limits, center: number }} limits
 * @param {{ left?: number, right?: number }} asked
 * @param {number} all how wide the screen is
 * @param {{ left: boolean, right: boolean }} seen the ones beside the conversation
 * @returns {Record<"left" | "right", { least: number, now: number, most: number }>} `most` is until where it can go now
 */
export function widthsOf({ left, right, center }, asked, all, seen) {
  const within = ({ least, most }, beside, width = most) => Math.round(Math.max(least, Math.min(width, most, all - center - beside)));
  const one = within(left, seen.right ? right.least : 0, asked.left ?? left.first);
  const other = within(right, seen.left ? one : 0, asked.right ?? right.first);
  return {
    left: { least: left.least, now: one, most: within(left, seen.right ? other : 0) },
    right: { least: right.least, now: other, most: within(right, seen.left ? one : 0) },
  };
}

/** What is seen of the frame of a page and of a window around the sidebars and the conversation, in pixels. */
export const FRAME = 8;
/** What is left between the frame, with the sidebars that are `seen`. */
export const framed = (all, seen) => all - FRAME * (2 + Object.values(seen).filter(Boolean).length);

/** Of a page and of a window, in pixels. */
export const PIXELS = { left: { least: 200, first: 248, most: 420 }, right: { least: 220, first: 264, most: 480 }, center: 440 };
