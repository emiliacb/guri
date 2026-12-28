/** A row of a sidebar that the mouse takes: to another place of its part, or to the favorites and out of them. The program carries it, and says where it is left. */

const FAVORITES = "favorites";

/** Where a row can be left, with the line that the program draws between two. `at` is its number in the part when it was drawn, which only says if what is left goes below it. */
const landing = (side, front, id, at) => ({ takes: ["land", side, front, id, at], place: { column: front, in: "", at, any: front === FAVORITES } });

export function createShift(navigation) {
  const { moving } = navigation;
  let from; // the part of the row that is carried, or the center

  /** Whether all of a place is for the favorites. Where they are a tab of the part that has the row, only their title is, and the rest puts the row in order. */
  const isAll = (ids) => from === FAVORITES || !ids.includes(from) || moving.isOver();
  const favoring = { takes: ["land in favorites"], tells: ["over favorites"] };

  /** The row is left on another one of a part, in a `slot` over or below it. Without one it is left where it was, or in a part that is not its own. */
  function land(side, front, on, at, { id, column }, slot) {
    const { rows, groups } = navigation.sidebar(side);
    const own = groups.find((one) => one.front === front)?.rows ?? [];
    if (slot === undefined) return moving.leave({ out: front !== column });
    const there = own.findIndex((row) => row.id === on);
    if (there < 0) return moving.leave();
    const next = own[there + (slot > at ? 1 : 0)];
    if (front === FAVORITES) return moving.leave({ before: next?.favorite ?? null });
    navigation.click(side, id, { index: next ? rows.indexOf(next) : rows.indexOf(own.at(-1)) + 1 }); // before Favorites goes away, which changes the numbers of the rows
    moving.leave();
  }

  return {
    /** What a row needs so the mouse can take it, and leave another one there. */
    of: (row, side, front, at) => ({
      ...(moving.canTake(row) && { carries: { to: "land", id: row.id, column: front, at: moving.canMove(row) ? at : undefined }, tells: ["carry", side, row.id] }),
      ...((moving.canMove(row) || front === FAVORITES) && landing(side, front, row.id, at)),
    }),
    /** What all of Favorites needs, also while none of its rows is seen. */
    under: (ids) => ids.includes(FAVORITES) && isAll(ids) && { key: FAVORITES, ...favoring },
    /** What the title of a part needs. */
    title: (id, ids) => id === FAVORITES && !isAll(ids) && favoring,
    /** Whether a part can be a tab. */
    joins: (part) => navigation.parts.joins(part, []),
    /** Whether the channel of a part would be a favorite if it is left there. */
    favors: (part) => Boolean(navigation.parts.favors(part)),
    /** The favorite that is in a `slot` of a side, or none for the end. */
    favoriteAt: (side, slot) => navigation.sidebar(side).groups.find(({ front }) => front === FAVORITES)?.rows[slot]?.favorite ?? null,
    isCarrying: () => from !== undefined,
    /** The program carries a row of the center, or left it. */
    carry(row, step) {
      from = step === "start" ? "center" : undefined;
      if (from) moving.take(row);
      else moving.leave();
    },
    does: {
      land,
      "land in favorites": () => moving.leave({ before: null }),
      /** A row of the center is left in the one with the id `to`. */
      "land into": (to, { id }) => void navigation.center.moveInto(id, to),
      "take out": () => moving.leave({ out: true }),
      /** @param {"start" | "end"} step What was left somewhere was said before its end, and the rest goes back. */
      carry(side, id, step) {
        const { rows, groups } = navigation.sidebar(side);
        const row = rows.find((one) => one.id === id);
        from = step === "start" ? groups.find((group) => group.rows.includes(row))?.front : undefined;
        if (from) moving.take(row);
        else moving.leave();
      },
      "over favorites": moving.over,
    },
  };
}
