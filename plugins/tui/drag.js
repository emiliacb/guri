/** What the mouse takes: a row of a list into one that takes it or to the favorites, a row of a sidebar to another place of its list, or to the favorites and out of them, the title of a part to any place of the two sidebars, the end of a part to make it taller, and the card of a board to a column. */
import { LEAST_ROWS, placeBefore } from "guri/ui";
import { targetOf } from "./titles.js";

/** The place that a card would have in a column, among the others: the one of the card that it is `on`, or the one `after` it, `first`, or the last one. Nothing if the one that it is on is not there now. */
export function placeIn(cards, { id, on, first = false, after = false }) {
  const at = on !== undefined ? cards.findIndex((one) => one.id === on) : first ? 0 : Infinity;
  if (at < 0) return undefined;
  const from = cards.findIndex((one) => one.id === id);
  const isAbove = from >= 0 && from <= at; // the ones after it go up when it leaves
  return placeBefore(cards, id, after || isAbove ? at + 1 : at);
}

/** @param {{ navigation: any }} options */
export function createDrag({ navigation }) {
  let dragged; // with the one that it is `over`: the id of a row, because others can come before it, the number of a column, or for a part a place of a sidebar
  const { parts, moving } = navigation;

  /** Whether a row that is left there is a favorite. Where Favorites is a tab of the part that has the row, only its title is for that, and the rest puts the row in order. */
  function isFavoring({ where, id }, below, ids = []) {
    const own = navigation.sidebar(where).groups.find(({ rows }) => rows.some((row) => row.id === id));
    return ids.includes("favorites") && (!own?.ids.includes("favorites") || moving.isOver() || below?.row?.of === "favorites");
  }

  /** The part that is taken, with what targetOf() says of where it is now. Its plugin can go off in the middle. */
  function part() {
    const carried = dragged?.part && parts.carried();
    return carried ? { id: carried.id, ...targetOf(parts, carried, dragged.over) } : undefined;
  }

  return {
    /** What a side, or the center, has to draw of it. */
    in(where) {
      if (dragged?.favors) return { id: dragged.id, wasPart: dragged.wasPart, over: dragged.line?.where === where ? dragged.line.id : undefined };
      return dragged?.where === where ? dragged : undefined;
    },
    /** What leaving a row there does to the favorites. */
    says: () => dragged?.favors ? "Leave it to have it in your favorites" : dragged?.isOut ? "Leave it to take it out of your favorites" : "",
    part,
    isOpen: () => Boolean(dragged),
    /** How many rows a part has while its end is dragged. */
    rowsOf: (id) => dragged?.tall === id ? dragged.rows : undefined,
    /** @param {any} taken what the mouse took @param {any} below what it is over now @param {import("./titles.js").Over} [place] the one of a sidebar where it is */
    move(taken, below, place) {
      if (!dragged && below?.id === taken.id && below.where === taken.where) return;
      if (taken.into) { // a row of a list
        if (!dragged) moving.take(taken.row);
        if (place?.ids?.includes("favorites")) {
          moving.over();
          dragged = { ...taken, into: undefined, favors: true, line: below?.row?.apart === "favorite" ? below : undefined };
          return;
        }
        dragged = { ...taken, over: below?.into && navigation.center.takes(taken.id, below.id) ? below.id : undefined };
        return;
      }
      if (taken.part && place?.ids?.includes("favorites") && parts.favors(taken.part)) { // it goes there as a row
        if (dragged?.part) parts.leave(true);
        if (!dragged?.favors) moving.take(taken.row);
        moving.over();
        dragged = { ...taken, part: undefined, favors: true, wasPart: true, line: below?.row?.apart === "favorite" ? below : undefined };
        return;
      }
      if (taken.part) {
        if (dragged?.favors) moving.leave();
        if (!dragged?.part) parts.take(taken.part);
        dragged = { part: taken.part, over: place?.side === "column" ? undefined : place };
        return;
      }
      if (!dragged && taken.where !== "center") moving.take(taken.row);
      const isFavorite = taken.where !== "center" && taken.row.apart === "favorite";
      if (taken.where !== "center" && !isFavorite && isFavoring(taken, below, place?.ids)) {
        moving.over();
        dragged = { ...taken, favors: true, line: below?.row?.apart === "favorite" ? below : undefined };
        return;
      }
      if (isFavorite && below?.row?.apart !== "favorite") {
        dragged = { ...taken, isOut: Boolean(place) && !place.ids?.includes("favorites") };
        return;
      }
      const isCard = taken.where === "center";
      const over = below?.where !== taken.where ? undefined : isCard ? below.index : moving.canMove(taken.row) ? below.id : undefined;
      dragged = { ...taken, over, on: below?.on, first: below?.first, after: below?.after, places: isCard && over !== undefined && navigation.center.takesPlace(taken.id, over) };
    },
    /** The end of a part goes some rows down, or up. */
    pull({ part: tall, rows, all }, by) {
      if (by || dragged) dragged = { tall, rows: Math.max(LEAST_ROWS, Math.min(all, rows + by)), all };
    },
    /** The keys do the same, a row at a time. `all` is how many rows the part has. */
    resize(part, all, step) {
      const { rows: { [part]: most } } = parts.now();
      const rows = Math.max(LEAST_ROWS, Math.min(most ?? all, all) + step);
      if (rows < all || most !== undefined) parts.change({ part, rows: rows < all ? rows : null });
    },
    /** @returns {boolean} whether there was one */
    cancel() {
      const was = Boolean(dragged);
      if (dragged?.part) parts.leave(true);
      moving.leave();
      dragged = undefined;
      return was;
    },
    /** The row goes in the place of the one where it was left, and that one makes room for it. A card goes to that column, and to that place if it takes one. @returns {boolean} whether there was one */
    drop() {
      if (dragged?.part) {
        const target = part();
        dragged = undefined;
        if (target) parts.aim(target.spot);
        parts.leave();
        return true;
      }
      if (dragged?.into) {
        const { id, over } = dragged;
        this.cancel();
        if (over !== undefined) void navigation.center.moveInto(id, over);
        return true;
      }
      const { where, id, index, over = index, places, tall, rows, all, favors, line, isOut } = dragged ?? {};
      if (favors || isOut) {
        dragged = undefined;
        moving.leave(favors ? { before: line?.row.favorite ?? null } : { out: true });
        return true;
      }
      const at = places ? placeIn(navigation.center.shown().columns[over].cards, dragged) : undefined;
      if (over !== undefined && where !== "center") { // before Favorites goes away, which changes the numbers of the rows
        const { rows } = navigation.sidebar(where);
        const [from, to] = [id, over].map((wanted) => rows.findIndex((row) => row.id === wanted));
        if (to >= 0 && to !== from) navigation.click(where, id, { index: to > from ? to + 1 : to });
      }
      if (!this.cancel()) return false;
      if (tall) parts.change({ part: tall, rows: rows < all ? rows : null });
      else if (where === "center") (places ? at !== undefined : over !== index) && navigation.center.move(id, over, at);
      return true;
    },
  };
}
