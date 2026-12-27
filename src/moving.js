/** Where the rows of a sidebar go when they are moved, among the ones of their level. The browser loads this file too. */
import { canPin } from "./options.js";

const isDirect = ({ name }) => name.startsWith("@");
const siblings = (rows, row) => rows.filter((one) => row.apart ? one.apart === row.apart : !one.apart && !one.part && !one.view && !one.does && !one.header && one.parent === row.parent && isDirect(one) === isDirect(row));
const beforeOf = (row) => ({ before: row && !row.empty ? row.id : null });

/** Where the row at an index is among the ones of its level, and how many of those are pinned. */
function levelAt(all, row, to) {
  const rows = siblings(all, row);
  return { rows, pins: rows.filter(({ pinned }) => pinned).length, index: rows.filter((one) => all.indexOf(one) < to).length };
}

/**
 * @param {object} options
 * @param {(path: string, input: object) => Promise<any>} options.edit
 * @param {() => any[]} options.channels all of them, also the ones that are behind Show all
 * @param {boolean} options.pins whether the arrows pin a conversation
 */
export function createMoving({ edit, channels, pins: canBePinned }) {
  const canMove = (row) => row.apart === "favorite" || (!row.does && !row.back && !row.bottom && !row.apart && !row.part && !row.view && !row.empty);
  const pin = ({ id }, pinned, more) => edit("PATCH /channels/:channel", { channel: id, pinned, ...more });

  /** The first one after a row that is behind Show all, because leaving something below the last one that is seen does not take it there. */
  function hiddenAfter(row) {
    const all = channels().filter(({ parent }) => parent !== undefined && parent === row?.parent);
    return all[all.findIndex(({ id }) => id === row?.id) + 1];
  }

  /** Puts a channel before the row at an index, or at the end, among the ones of its level. The pinned ones stay over the others. */
  function place(all, row, to) {
    const { rows, pins, index } = levelAt(all, row, to);
    if (!canMove(row)) return;
    const at = row.pinned ? index : Math.max(index, pins);
    if (rows[at] === row || rows[at - 1] === row) return;
    if (row.channel) edit("PATCH /sidebars", { favorite: row.channel, before: rows[at] ? String(rows[at].channel) : null });
    else edit("PATCH /channels/:channel", { channel: row.id, ...beforeOf(rows[at] ?? hiddenAfter(rows.at(-1))) });
  }

  return {
    canMove, pin,
    /** Leaves a channel before the row at an index, or at the end. One that is taken out of the pinned ones is not pinned anymore, and past the last of all it is out, also when all of them are pinned. */
    drop(all, row, to) {
      const { rows, pins, index } = levelAt(all, row, to);
      if (row.pinned && (index > pins || index === rows.length || to < all.indexOf(rows[0]))) pin(row, false, beforeOf(rows[Math.max(index, pins)]));
      else place(all, row, to);
    },
    /** Moves a row over the one before it, or below the next one. */
    step(rows, row, by) {
      const same = siblings(rows, row);
      const next = same[same.indexOf(row) + by];
      if (canBePinned && canPin(row) && by < 0 && !row.pinned && (!next || next.pinned)) pin(row, true, { before: null });
      else if (by > 0 && row.pinned && !next?.pinned) pin(row, false, beforeOf(next));
      else if (next) place(rows, row, rows.indexOf(next) + (by > 0 ? 1 : 0));
    },
  };
}
