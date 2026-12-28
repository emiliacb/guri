/**
 * The pages of a wiki as rows of a sidebar, below the link that opens it: the tree and the field where a name is written. The browser loads this file too.
 */

import { byId } from "./view.js";

/** The pages that one is inside of, and itself. */
function wayTo(pages, channel) {
  const way = new Set();
  let depth = Infinity;
  for (let i = pages.findIndex((page) => page.channel === channel); i >= 0; i--) {
    if (pages[i].depth >= depth) continue;
    way.add(pages[i].channel);
    depth = pages[i].depth;
  }
  return way;
}

/** The pages without the ones in `away`: what is inside one goes to its place. The first one stays. */
export function pagesOut([first, ...pages], away) {
  const over = []; // the depths of the ones away that the next page can be inside of
  return first ? [first, ...pages.flatMap((page) => {
    while (over.length && page.depth <= over.at(-1)) over.pop();
    const depth = page.depth - over.length;
    if (away.includes(page.channel)) over.push(page.depth);
    return away.includes(page.channel) ? [] : [{ ...page, depth }];
  })] : [];
}

/** The page that the field is for: the one that it renames, or after all that is inside the one that gets another. */
function withField(rows, naming) {
  if (!naming) return rows;
  const at = rows.findIndex(({ id }) => id === (naming.renames ?? naming.inside));
  const depth = at < 0 ? 1 : rows[at].depth + (naming.renames ? 0 : 1);
  const field = { id: "naming page", apart: "page", name: "", title: "", depth, naming };
  if (naming.renames && at >= 0) return rows.toSpliced(at, 1, field);
  const after = at < 0 ? -1 : rows.findIndex((row, i) => i > at && row.depth < depth);
  return rows.toSpliced(after < 0 ? rows.length : after, 0, field);
}

/**
 * @param {any} app
 * @param {{ top: string, pages: any[], naming: any }} view `top` is the row of the link, the first of the `pages` is the one of that link, and `naming` is the name that is being written
 */
export function pageRows(app, { top, pages: [, ...pages], naming }) {
  const { state } = app;
  const way = new Set([...wayTo(pages, state.channel), ...wayTo(pages, naming?.inside)]);
  const isOpen = (id) => {
    const { open, channel } = state.unfolded[id] ?? {};
    return id === naming?.inside || open || (way.has(id) && (open === undefined || channel !== state.channel));
  };
  const rows = [];
  let folded = Infinity; // the depth of the one whose pages are not seen
  for (const [i, { channel: id, title, depth }] of pages.entries()) {
    if (depth > folded) continue;
    const more = pages[i + 1]?.depth > depth;
    const unfolded = more && isOpen(id);
    folded = more && !unfolded ? depth : Infinity;
    const parent = rows.findLast((one) => one.depth <= depth)?.id ?? top;
    rows.push({ ...byId(app.places(), id), id, parent, name: app.placeName(id) ?? "", title, apart: "page", depth: depth + 1, more, unfolded, unseen: app.unseen(id), news: false });
  }
  return withField(rows, naming);
}
