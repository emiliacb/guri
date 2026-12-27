/**
 * Which messages of a long conversation a screen draws: the ones that are seen and a margin over and under. The rest is only their height, which is
 * the one that was measured, or an estimate until then. Each screen has its own unit: pixels, or rows of a terminal. The browser loads this file too.
 */

/**
 * @param {{ estimate: number, margin: number }} options the height of one that was never drawn, and how much is drawn beyond what is seen
 */
export function createWindowing({ estimate, margin }) {
  const heights = new Map(); // by key
  const heightOf = (key) => heights.get(key) ?? estimate;

  /** From an index, how many are needed in a direction to fill some room. @returns {number} the index where it stops, which is not one of them */
  function reach(keys, index, step, room) {
    for (; index >= 0 && index < keys.length && room > 0; index += step) room -= heightOf(keys[index]);
    return index;
  }

  const sum = (keys, from, to) => {
    let total = 0;
    for (let i = from; i < to; i++) total += heightOf(keys[i]);
    return total;
  };

  return {
    /** @returns {boolean} whether it was not known */
    measure(key, height) {
      if (heights.get(key) === height) return false;
      heights.set(key, height);
      return true;
    },
    /** With another width everything has another height. */
    forget: () => heights.clear(),
    heightOf,
    /** The one that is at a distance from the top, for who drags the bar to where nothing is drawn. */
    at(keys, offset) {
      return keys[Math.min(keys.length - 1, Math.max(0, reach(keys, 0, 1, offset + 1) - 1))];
    },
    /**
     * What to draw of the keys, which are from top to bottom. Without `keep` the person is at the end. With it, that one is in sight, at the top or
     * below, and what is drawn is around it, so what arrives at the end moves nothing. The ones of `also` are drawn wherever they are.
     * @param {any[]} keys
     * @param {{ size: number, keep?: any, also?: any[] }} view `size` is the height of what is seen
     * @returns {({ key: any, index: number } | { gap: number, after: any })[]} from top to bottom, and in the place of what is not drawn, its height and the key above it
     */
    draw(keys, { size, keep, also = [] }) {
      const kept = keep === undefined ? -1 : keys.indexOf(keep);
      const from = reach(keys, kept < 0 ? keys.length - 1 : kept, -1, size + margin + (kept < 0 ? 0 : heightOf(keys[kept]))) + 1;
      const to = kept < 0 ? keys.length : reach(keys, kept, 1, size + margin);
      const apart = [...new Set(also.map((key) => keys.indexOf(key)))].filter((index) => index >= 0 && (index < from || index >= to)).sort((a, b) => a - b);
      const parts = [];
      let next = 0; // the first one that is neither drawn nor in a gap
      const gapUpTo = (index) => {
        if (index > next) parts.push({ gap: sum(keys, next, index), after: keys[next - 1] });
      };
      const one = (index) => {
        gapUpTo(index);
        parts.push({ key: keys[index], index });
        next = index + 1;
      };
      for (const index of apart) if (index < from) one(index);
      for (let index = from; index < to; index++) one(index);
      for (const index of apart) if (index >= to) one(index);
      gapUpTo(keys.length);
      return parts;
    },
  };
}
