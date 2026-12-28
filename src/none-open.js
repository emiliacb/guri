/** What the center says while nothing of a list is open. The browser loads this file too. */

export const EMPTY = {
  list: "Nothing here yet. Ask an agent for it in any conversation.",
  board: "Nobody has work yet. Ask an agent or a person for something, and here you see how it goes.",
  pages: "Nothing here yet.",
};
export const CHOOSE = "Choose one at the left.";

/** The places of a part, at the `path`, while none is open. The ones of a view with pages can be none. */
export function placesOf(path, { title, isBeside, hasRows = true }, { pages, lists = [], loaded, error, canAdd } = {}) {
  const isEmpty = Boolean(loaded && !error && !pages.length && !lists.length);
  const note = isEmpty ? EMPTY.pages : !isBeside ? "" : error || (hasRows ? CHOOSE : ""); // the list itself says what failed
  return { path, kind: "places", title, isBeside, note, failed: Boolean(error && note === error), adds: isEmpty && canAdd ? [{ title: "new page", key: "n" }] : [] };
}
