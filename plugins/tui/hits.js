/** Where the mouse can press. What is drawn says it: a row can have parts that do something, and a whole area can take the wheel. */

/**
 * What a place does: `run` with a click, `edge` the sidebar or the column that a drag makes wider, `menu` with the other button `wheel` with a step up or down, `drag` what it takes, `over` the place of a sidebar for a part that is dragged, and `tall` the end of a part, which makes it taller. One that `keeps` the small field that is open does not close it, and the one that `writes` is the field of the messages, where a click leaves the words that fit.
 * @typedef {{ run?: () => void, edge?: "left" | "right" | "column", menu?: () => void, wheel?: (step: number) => void, keeps?: boolean, writes?: boolean, drag?: any, over?: import("./titles.js").Over, tall?: { part: string, rows: number, all: number } }} Does
 * @typedef {Does & { top: number, bottom: number, from: number, to: number }} Hit from a row and a column to the ones after the last
 * @typedef {string | { text: string, hits: (Does & { from: number, to: number })[] }} Row
 */

/**
 * A row made of its parts, one after the other.
 * @param {...(string | Does & { text: string } | Row)} parts
 * @returns {Row}
 */
export function rowOf(...parts) {
  const hits = [];
  let at = 0;
  for (const part of parts) {
    const { text, hits: inside, ...does } = typeof part === "string" ? { text: part } : part;
    const size = Bun.stringWidth(text);
    if (inside) hits.push(...inside.map((hit) => ({ ...hit, from: hit.from + at, to: hit.to + at })));
    else if (Object.keys(does).length) hits.push({ ...does, from: at, to: at + size });
    at += size;
  }
  return { text: parts.map(textOf).join(""), hits };
}

export const textOf = (row) => typeof row === "string" ? row : row.text;

/** A row where all of it does something, below what its parts do. @returns {Row} */
export const under = (row, width, does) => ({ text: textOf(row), hits: [{ ...does, from: 0, to: width }, ...(typeof row === "string" ? [] : row.hits)] });

/** Where the parts of some rows are on the screen. @returns {Hit[]} */
export const hitsOf = (rows, top = 0, left = 0) => rows.flatMap((row, i) => typeof row === "string" ? [] : row.hits.map((hit) => ({ ...hit, top: top + i, bottom: top + i + 1, from: hit.from + left, to: hit.to + left })));

/** What does that where the mouse is. What was drawn last is over the others. */
export const hitAt = (hits, { row, column }, does) => hits.findLast((hit) => hit[does] && row >= hit.top && row < hit.bottom && column >= hit.from && column < hit.to);
