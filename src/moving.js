/** Where the rows of a sidebar go when they are moved: among the ones of their level, or to the favorites and out of them. The browser loads this file too. */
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
  let carried; // the channel of the row that the mouse has, and whether it was `over` Favorites, which opens then

  const favorites = () => app.me().sidebars?.favorites ?? [];
  const after = (channel) => favorites()[favorites().indexOf(channel) + 1] ?? null;
  const sayOf = (channel) => shownPlace(app, byId(app.places(), channel)?.name ?? String(channel));
  const add = (channel, before) => edit("PATCH /sidebars", { favorite: channel, before: before === null ? null : String(before) });
  const remove = (channel) => edit("PATCH /channels/:channel", { channel, favorite: false });

  /** The channel that would be a favorite if this row is one, or nothing if it cannot be. */
  function channelOf({ id, apart, of, channel, name, empty, naming, header, view, does }) {
    if (apart === "favorite") return channel;
    if (apart === "part") return ofPart(of);
    if (naming || header || view || ["whose", "me", "settings"].includes(apart)) return undefined;
    return byId(app.places(), id)?.id ?? (empty && !does && name.startsWith("@") ? name : undefined);
  }
  /** The channel of a view, if it is one that is opened. */
  function ofPart(id) {
    const view = app.views().find(({ path }) => path === id);
    return view?.channel && app.places().find(({ name }) => name === `#${view.channel}`)?.id;
  }

  /** Puts a channel in the favorites before another one, or at the end. */
  function favor(channel, before) {
    const isOne = favorites().includes(channel);
    if (isOne && (before === channel || before === after(channel))) return;
    void add(channel, before);
    if (parts.places().folded.favorites) parts.change({ part: "favorites", folded: false });
    if (!isOne) told({ text: `${sayOf(channel)} is in your favorites`, undo: () => remove(channel) });
  }

  function takeOut(channel) {
    const next = after(channel);
    void remove(channel);
    told({ text: `${sayOf(channel)} is not in your favorites`, undo: () => add(channel, next) });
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
    if (row.channel) void edit("PATCH /sidebars", { favorite: row.channel, before: rows[at] ? String(rows[at].channel) : null });
    else void edit("PATCH /channels/:channel", { channel: row.id, ...beforeOf(rows[at] ?? hiddenAfter(rows.at(-1))) });
  }

  return {
    canMove, drop, ofPart,
    /** Whether the mouse can take a row somewhere. */
    canTake: (row) => canMove(row) || (row.apart !== "part" && channelOf(row) !== undefined),
    /** What makes the channel of a part a favorite, if it has one: before another one, or null for the end. Without a place, one that is a favorite stays where it is. */
    favors(part) {
      const channel = ofPart(part);
      return channel && ((before) => { if (before !== undefined || !favorites().includes(channel)) favor(channel, before ?? null); });
    },
    /** The mouse takes a row. */
    take(row) { carried = { channel: channelOf(row), over: false }; },
    /** It is over Favorites, which stays open until the row is left. @returns {boolean} whether it opens now */
    over() {
      if (carried?.channel === undefined || carried.over) return false;
      return carried.over = true;
    },
    isOver: () => Boolean(carried?.over),
    /** Whether the mouse has a row that can be a favorite. */
    isCarrying: () => carried?.channel !== undefined,
    /** It is left in the favorites, `before` another one or null for the end, or `out` of them, which takes it back to its part, or as it was. */
    leave({ before, out } = {}) {
      const { channel } = carried ?? {};
      carried = undefined;
      if (channel === undefined) return;
      if (before !== undefined) favor(channel, before);
      else if (out && favorites().includes(channel)) takeOut(channel);
    },
    /** Moves a row over the one before it, or below the next one. */
    step(rows, row, by) {
      const same = siblings(rows, row);
      const next = same[same.indexOf(row) + by];
      if (next) drop(rows, row, rows.indexOf(next) + (by > 0 ? 1 : 0));
    },
  };
}
