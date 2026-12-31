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

const isOnFavorites = (place) => Boolean(place?.ids?.includes("favorites"));

/** @param {{ navigation: any }} options */
export function createDrag({ navigation }) {
  const { parts, moving, center } = navigation;
  /**
   * What is dragged, where it is now: what a side or the center draws `in` it, what the line below `says`, the `part` that is taken, the rows of the one that is made `tall`, and what happens when it is left there.
   * @type {{ in?: (where: string) => any, says?: string, part?: () => any, tall?: string, rows?: number, leave: () => void } | undefined}
   */
  let now;

  /** Over Favorites, before the one that it is on, or at the end. */
  function favors({ id, part }, below) {
    moving.over();
    const line = below?.row?.apart === "favorite" ? below : undefined;
    return {
      in: (where) => ({ id, wasPart: Boolean(part), over: line?.where === where ? line.id : undefined }),
      says: "Leave it to have it in your favorites",
      leave: () => moving.leave({ before: line?.row.favorite ?? null }),
    };
  }

  /** A row of a list, into one that takes it. */
  function listed(taken, below, place) {
    const { where, id, row } = taken;
    if (!now) moving.take(row);
    if (isOnFavorites(place)) return favors(taken, below);
    const over = below?.into && center.takes(id, below.id) ? below.id : undefined;
    return { in: (side) => side === where ? { id, over } : undefined, leave() { if (over !== undefined) void center.moveInto(id, over); } };
  }

  /** A card, to a column, and to a place of it if it takes one. */
  function card({ where, id, index }, below) {
    const { index: over, on, first, after } = below?.where === where ? below : {};
    const places = over !== undefined && center.takesPlace(id, over);
    const seen = { id, over, on, first, after, places };
    return {
      in: (side) => side === where ? seen : undefined,
      leave() {
        const at = places ? placeIn(center.shown().columns[over].cards, seen) : undefined;
        if (places ? at !== undefined : over !== undefined && over !== index) center.move(id, over, at);
      },
    };
  }

  /** A row of a sidebar, to another place of its list, or a favorite out of them. */
  function row(taken, below, place) {
    const { where, id, row: own } = taken;
    const draws = (over) => (side) => side === where ? { id, over } : undefined;
    if (!now) moving.take(own);
    if (own.apart === "favorite" && below?.row?.apart !== "favorite") {
      const out = Boolean(place) && !isOnFavorites(place);
      return { in: draws(), says: out ? "Leave it to take it out of your favorites" : "", leave: () => moving.leave({ out }) };
    }
    if (own.apart !== "favorite" && isOnFavorites(place)) { // where it is a tab of the part that has the row, only its title is for that, and the rest puts the row in order
      const { ids } = navigation.sidebar(where).groups.find(({ rows }) => rows.some((one) => one.id === id)) ?? {};
      if (!ids?.includes("favorites") || moving.isOver() || below?.row?.of === "favorites") return favors(taken, below);
    }
    const over = below?.where === where && moving.canMove(own) ? below.id : undefined;
    return {
      in: draws(over),
      leave() {
        const { rows } = navigation.sidebar(where);
        const [from, to] = [id, over].map((wanted) => rows.findIndex((one) => one.id === wanted));
        if (over !== undefined && to >= 0 && to !== from) navigation.click(where, id, { index: to > from ? to + 1 : to });
      },
    };
  }

  /** The title of a part, to a place of the sidebars, or to Favorites as a row if it can be one. */
  function title(taken, below, place) {
    if (isOnFavorites(place) && parts.favors(taken.part)) {
      if (now?.part) parts.leave(true);
      moving.take(taken.row);
      return favors(taken, below);
    }
    moving.leave();
    if (!now?.part) parts.take(taken.part);
    const over = place?.side === "column" ? undefined : place;
    function part() {
      const carried = parts.carried(); // its plugin can go off in the middle
      return carried && { id: carried.id, ...targetOf(parts, carried, over) };
    }
    return {
      part,
      leave() {
        const target = part();
        if (target) parts.aim(target.spot);
        parts.leave();
      },
    };
  }

  /** @returns {boolean} whether there was one */
  function end(canceled) {
    if (!now) return false;
    const was = now;
    now = undefined;
    if (!canceled) was.leave();
    else if (was.part) parts.leave(true);
    moving.leave(); // the last, because Favorites goes away and that changes the numbers of the rows
    return true;
  }

  return {
    /** What a side, or the center, has to draw of it. */
    in: (where) => now?.in?.(where),
    /** What leaving a row there does to the favorites. */
    says: () => now?.says ?? "",
    /** The part that is taken, with what targetOf() says of where it is now. */
    part: () => now?.part?.(),
    isOpen: () => Boolean(now),
    /** How many rows a part has while its end is dragged. */
    rowsOf: (id) => now?.tall === id ? now.rows : undefined,
    cancel: () => end(true),
    drop: () => end(false),
    /** @param {any} taken what the mouse took @param {any} below what it is over now @param {import("./titles.js").Over} [place] the one of a sidebar where it is */
    move(taken, below, place) {
      if (!now && below?.id === taken.id && below.where === taken.where) return;
      const moves = taken.into ? listed : taken.part ? title : taken.where === "center" ? card : row;
      now = moves(taken, below, place);
    },
    /** The end of a part goes some rows down, or up. */
    pull({ part: tall, rows: first, all }, by) {
      if (!by && !now) return;
      const rows = Math.max(LEAST_ROWS, Math.min(all, first + by));
      now = { tall, rows, leave: () => parts.change({ part: tall, rows: rows < all ? rows : null }) };
    },
    /** The keys do the same, a row at a time. `all` is how many rows the part has. */
    resize(part, all, step) {
      const { rows: { [part]: most } } = parts.now();
      const rows = Math.max(LEAST_ROWS, Math.min(most ?? all, all) + step);
      if (rows < all || most !== undefined) parts.change({ part, rows: rows < all ? rows : null });
    },
  };
}
