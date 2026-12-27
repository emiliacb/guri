/** Where the rows of a sidebar go when they are moved, among the ones of their level. The browser loads this file too. */
const isDirect = ({ name }) => name.startsWith("@");
const siblings = (rows, row) => rows.filter((one) => row.apart ? one.apart === row.apart : !one.apart && !one.part && !one.view && !one.does && !one.header && one.parent === row.parent && isDirect(one) === isDirect(row));
const beforeOf = (row) => ({ before: row && !row.empty ? row.id : null });

/**
 * @param {object} options
 * @param {(path: string, input: object) => Promise<any>} options.edit
 * @param {() => any[]} options.channels all of them, also the ones that are behind Show all
 */
export function createMoving({ edit, channels }) {
  const canMove = (row) => row.apart === "favorite" || (!row.does && !row.back && !row.bottom && !row.apart && !row.part && !row.view && !row.empty);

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
    if (row.channel) edit("PATCH /sidebars", { favorite: row.channel, before: rows[at] ? String(rows[at].channel) : null });
    else edit("PATCH /channels/:channel", { channel: row.id, ...beforeOf(rows[at] ?? hiddenAfter(rows.at(-1))) });
  }

  return {
    canMove, drop,
    /** Moves a row over the one before it, or below the next one. */
    step(rows, row, by) {
      const same = siblings(rows, row);
      const next = same[same.indexOf(row) + by];
      if (next) drop(rows, row, rows.indexOf(next) + (by > 0 ? 1 : 0));
    },
  };
}
