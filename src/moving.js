/** Where the rows of a sidebar go when they are moved: among the ones of their level, or to the favorites and out of them. The browser loads this file too. */
import { thingOf, viewWith } from "./favorites.js";
import { byId } from "./view.js";
import { shownPlace } from "./who.js";

const isDirect = ({ name }) => name.startsWith("@");
const siblings = (rows, row) => rows.filter((one) => row.apart ? one.apart === row.apart : !one.apart && !one.part && !one.view && !one.does && !one.header && one.parent === row.parent && isDirect(one) === isDirect(row));
const beforeOf = (row) => ({ before: row && !row.empty ? row.id : null });

/**
 * @param {object} options
 * @param {any} options.app
 * @param {any} options.parts what createParts() gives
 * @param {(path: string, input: object) => Promise<any>} options.edit
 * @param {(did: { text: string, undo?: () => void }) => void} options.told
 * @param {() => any[]} options.channels all of them, also the ones that are behind Show all
 */
export function createMoving({ app, parts, edit, told, channels }) {
  let carried; // the `favorite` that the row that the mouse has would be, whether it `isOne` that is taken from there, and whether it was `over` Favorites, which opens then

  const favorites = () => app.me().sidebars?.favorites ?? [];
  const after = (favorite) => favorites()[favorites().indexOf(favorite) + 1] ?? null;
  function sayOf(favorite) {
    const thing = thingOf(app, favorite);
    return viewWith(app.views(), favorite) ? thing?.title ?? "It" : shownPlace(app, thing?.name ?? String(favorite));
  }
  const add = (favorite, before) => edit("PATCH /favorites", { favorite, before });
  const remove = (favorite) => edit("PATCH /favorites", { favorite, out: true });

  /** What a row would be in the favorites, or nothing if it cannot be there. */
  function favoriteOf({ id, apart, of, favorite, name, empty, naming, header, view, does, actions }) {
    if (apart === "favorite") return favorite;
    if (apart === "part") return ofPart(of);
    if (view && !header) return actions.length ? id : undefined;
    if (naming || header || ["whose", "me", "settings"].includes(apart)) return undefined;
    return byId(app.places(), id)?.id ?? (empty && !does && name.startsWith("@") ? name : undefined);
  }
  /** The channel of a view, if it is one that is opened. */
  function ofPart(id) {
    const view = app.views().find(({ path }) => path === id);
    return view?.channel && app.places().find(({ name }) => name === `#${view.channel}`)?.id;
  }

  /** Puts something in the favorites before another one, or at the end. */
  function favor(favorite, before) {
    const isOne = favorites().includes(favorite);
    if (isOne && (before === favorite || before === after(favorite))) return;
    void add(favorite, before);
    if (parts.places().folded.favorites) parts.change({ part: "favorites", folded: false });
    if (!isOne) told({ text: `${sayOf(favorite)} is in your favorites`, undo: () => remove(favorite) });
  }

  function takeOut(favorite) {
    const next = after(favorite);
    void remove(favorite);
    told({ text: `${sayOf(favorite)} is not in your favorites`, undo: () => add(favorite, next) });
  }

  const canMove = (row) => row.apart === "favorite" || (!row.does && !row.header && !row.naming && !row.back && !row.bottom && !row.apart && !row.part && !row.view && !row.empty);

  /** The first one after a row that is behind Show all, because leaving something below the last one that is seen does not take it there. */
  function hiddenAfter(row) {
    const all = channels().filter(({ parent }) => parent !== undefined && parent === row?.parent);
    return all[all.findIndex(({ id }) => id === row?.id) + 1];
  }

  /** Leaves a row before the one at an index, or at the end, among the ones of its level. */
  function drop(all, row, to) {
    if (!canMove(row)) return;
    const rows = siblings(all, row);
    const at = rows.filter((one) => all.indexOf(one) < to).length;
    if (rows[at] === row || rows[at - 1] === row) return;
    if (row.apart === "favorite") void add(row.favorite, rows[at]?.favorite ?? null);
    else void edit("PATCH /channels/:channel", { channel: row.id, ...beforeOf(rows[at] ?? hiddenAfter(rows.at(-1))) });
  }

  return {
    canMove, drop, ofPart, favoriteOf,
    /** Whether the mouse can take a row somewhere. */
    canTake: (row) => canMove(row) || (row.apart !== "part" && favoriteOf(row) !== undefined),
    /** What makes the channel of a part a favorite, if it has one: before another one, or null for the end. Without a place, one that is a favorite stays where it is. */
    favors(part) {
      const channel = ofPart(part);
      return channel && ((before) => { if (before !== undefined || !favorites().includes(channel)) favor(channel, before ?? null); });
    },
    /** The mouse takes a row. */
    take(row) { carried = { favorite: favoriteOf(row), isOne: row.apart === "favorite", over: false }; },
    /** It is over Favorites, which stays open until the row is left. @returns {boolean} whether it opens now */
    over() {
      if (carried?.favorite === undefined || carried.over) return false;
      return carried.over = true;
    },
    isOver: () => Boolean(carried?.over),
    /** Whether the mouse has a row that can be a favorite. */
    isCarrying: () => carried?.favorite !== undefined,
    /** It is left in the favorites, `before` another one or null for the end, or `out` of them, which takes it back to its part, or as it was. */
    leave({ before, out } = {}) {
      const { favorite, isOne } = carried ?? {};
      carried = undefined;
      if (favorite === undefined) return;
      if (before !== undefined) favor(favorite, before);
      else if (out && isOne && favorites().includes(favorite)) takeOut(favorite);
    },
    /** Moves a row over the one before it, or below the next one. */
    step(rows, row, by) {
      const same = siblings(rows, row);
      const next = same[same.indexOf(row) + by];
      if (next) drop(rows, row, rows.indexOf(next) + (by > 0 ? 1 : 0));
    },
  };
}
