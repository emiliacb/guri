/**
 * What a favorite is: a channel by its id, or a row of a view as the path of the view and the id of the row, like "GET /files folder 12". So any row that can be opened can be one, and
 * its plugin has nothing to do. The browser loads this file too.
 */
import { byId } from "./view.js";

/** How a row of a view is said as a favorite. */
export const favoriteIn = (path, id) => `${path} ${id}`;

/** A row of the list that is in the center, as the sidebars have the ones of a view. Nothing for one that opens nothing. */
export function rowIn({ kind, path, rows } = {}, id) {
  const row = kind === "list" ? byId(rows, id) : undefined;
  return row?.actions?.length ? { ...row, id: favoriteIn(path, id), view: path } : undefined;
}

/** The view that has a favorite, if it is a row of one that is there now. */
export const viewWith = (views, favorite) => views.find(({ path }) => String(favorite).startsWith(favoriteIn(path, "")));

/** The channel or the row that a favorite is, or nothing if it is gone or did not arrive yet. It asks for its view, because nothing else does while the view is not on the screen. */
export function thingOf(app, favorite) {
  const view = viewWith(app.views(), favorite);
  return view ? app.view(view.path, true).items.find(({ id }) => favoriteIn(view.path, id) === favorite) : byId(app.places(), favorite);
}
