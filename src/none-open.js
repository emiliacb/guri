/** What the center says while nothing of a list is open. The browser loads this file too. */

export const EMPTY = {
  list: "Nothing here yet. Ask an agent for it in any conversation.",
  board: "Nobody has work yet. Ask an agent or a person for something, and here you see how it goes.",
  pages: "Nothing here yet.",
  start: "There are no pages yet.",
};
const PAGES = "Pages"; // over what the column has, where it is below the lists of a start
export const CHOOSE = "Choose one at the left.";

/** The places of a part, at the `path`, while none is open. A view with pages can have none, and has the lists of its `start`. */
export function placesOf(path, { title, isBeside, hasRows = true }, { pages, start, loaded, error, canAdd } = {}) {
  const isEmpty = Boolean(loaded && !error && !pages.length);
  const isWaiting = pages && !loaded;
  const note = isEmpty ? EMPTY.start : !isBeside ? "" : error || (hasRows && !isWaiting && !start?.length ? CHOOSE : ""); // the list itself says what failed
  return { path, kind: "places", title, isBeside, start, under: start && pages.length && !isBeside ? PAGES : "", note, failed: Boolean(error && note === error), adds: isEmpty && canAdd ? [{ title: "new page", key: "n" }] : [] };
}
