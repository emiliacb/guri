/** A row of a sidebar that the mouse takes: to another place of its part, or to the favorites and out of them. The program carries it, and says where it is left. */

const FAVORITES = "favorites";

/** Where a row can be left, with the line that the program draws between two. `at` is its number in the part. */
const landing = (side, front, at) => ({ takes: ["land", side, front], place: { column: front, in: "", at, any: front === FAVORITES } });

export function createShift(navigation) {
  const { moving } = navigation;
  let isCarrying = false;

  /** The row is left before the one that is in the `slot` of a part. Without one it is left where it was, or in a part that is not its own. */
  function land(side, front, { id, column }, slot) {
    const { rows, groups } = navigation.sidebar(side);
    const own = groups.find((one) => one.front === front)?.rows ?? [];
    if (slot === undefined) return moving.leave({ out: front !== column });
    if (front === FAVORITES) return moving.leave({ before: own[slot]?.channel ?? null });
    navigation.click(side, id, { index: own[slot] ? rows.indexOf(own[slot]) : rows.indexOf(own.at(-1)) + 1 }); // before Favorites goes away, which changes the numbers of the rows
    moving.leave();
  }

  return {
    /** What a row needs so the mouse can take it, and leave another one there. */
    of: (row, side, front, at) => ({
      ...(moving.canTake(row) && { carries: { to: "land", id: row.id, column: front, at: moving.canMove(row) ? at : undefined }, tells: ["carry", side, row.id] }),
      ...((moving.canMove(row) || front === FAVORITES) && landing(side, front, at)),
    }),
    /** What all of Favorites needs, also while none of its rows is seen. */
    under: (ids) => ids.includes(FAVORITES) && { key: FAVORITES, takes: ["land in favorites"], tells: ["over favorites"] },
    /** Whether a part can be a tab. */
    joins: (part) => navigation.parts.joins(part, []),
    /** Whether the first page of a part would be a favorite if it is left there. */
    favors: (part) => Boolean(navigation.parts.favors(part)),
    /** The favorite that is in a `slot` of a side, or none for the end. */
    favoriteAt: (side, slot) => navigation.sidebar(side).groups.find(({ front }) => front === FAVORITES)?.rows[slot]?.channel ?? null,
    isCarrying: () => isCarrying,
    does: {
      land,
      "land in favorites": () => moving.leave({ before: null }),
      "take out": () => moving.leave({ out: true }),
      /** @param {"start" | "end"} step What was left somewhere was said before its end, and the rest goes back. */
      carry(side, id, step) {
        isCarrying = step === "start";
        if (isCarrying) moving.take(navigation.sidebar(side).rows.find((row) => row.id === id));
        else moving.leave();
      },
      "over favorites": moving.over,
    },
  };
}
