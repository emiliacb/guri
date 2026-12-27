/**
 * The pages of a wiki as rows of a sidebar, below the link that opens it: the tree, the field where a name is written, and the headings of the
 * page that is open. The browser loads this file too.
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
 * @param {{ pages: any[], outline: { title: string, depth: number }[], naming: any, run: (id: string) => void }} view the first of the `pages` is the one of the link, `naming` is the name that is being written, and `run` goes to a heading
 */
export function pageRows(app, { pages: [, ...pages], outline, naming, run }) {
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
    rows.push({ ...byId(app.places(), id), id, name: app.placeName(id) ?? "", title, apart: "page", depth: depth + 1, more, unfolded, unseen: app.unseen(id), news: false });
  }
  const headings = outline.map(({ title, depth }, i) => ({
    id: `heading ${i}`, apart: "page", name: "", title, depth: depth + 1, outline: true, empty: true, ...(!i && { starts: "On this page" }), says: "goes to it", does: () => run(`heading ${i}`),
  }));
  return [...withField(rows, naming), ...headings];
}
