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

/**
 * What there is room for beside the text of the center, which keeps its width: at its left the column with the places around what is open, and with what that one leaves the titles of a page at its right.
 * @param {{ column: Limits, titles: number, text: number }} limits
 * @param {{ column?: number }} asked
 * @param {number} room how wide the center is
 */
export function besideText({ column: { least, first, most }, titles, text }, asked, room) {
  const left = room - text;
  const within = (width) => Math.round(Math.max(least, Math.min(width, most, left)));
  const now = within(asked.column ?? first);
  return { column: { least, now, most: within(most), fits: left >= least }, titles: { fits: left >= titles } };
}

/** Of a page and of a window, in pixels. */
export const PIXELS = { left: { least: 200, first: 248, most: 420 }, right: { least: 220, first: 264, most: 480 }, center: 440, column: { least: 200, first: 248, most: 420 }, titles: 220, text: 640 };
