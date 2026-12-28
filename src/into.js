/**
 * A row of a list that goes into another one that takes it, like a file into a folder: the mouse leaves it there, and with the keys it goes over the ones
 * that take it. The browser loads this file too.
 */
import { STEP } from "./keys.js";
import { byId } from "./view.js";

/** @param {{ app: any, edit: (path: string, input: object) => Promise<any>, redraw: () => void, rows: () => any[], path: () => string }} options `rows` and `path` are the ones of the list that is shown */
export function createInto({ app, edit, redraw, rows: shown, path: at }) {
  let held; // the `id` of the row that the keys took, and the one where it would go `to`
  let moving; // the same for one that was left there, until the list says it. With `was`, the rows from before

  /** Whether a row can be left in another one, where it is not already. */
  function takes(rows, id, to) {
    const row = byId(rows, id);
    return Boolean(row && !row.stays && !row.actions?.[0]?.folds && row.parent !== to && byId(rows, to)?.drop);
  }
  const canTake = (rows, id) => rows.some((one) => takes(rows, id, one.id));

  /** The rows, with the one that goes into another one already there. */
  function placed(rows) {
    if (moving?.was && moving.was !== rows) moving = undefined;
    const { id, to } = moving ?? {};
    const row = moving && byId(rows, id);
    if (!row || !byId(rows, to)) return rows;
    const rest = rows.filter((one) => one !== row);
    const isInside = ({ id: own, parent }) => own === to || (parent !== undefined && isInside(byId(rest, parent)));
    return rest.toSpliced(rest.findLastIndex(isInside) + 1, 0, { ...row, parent: to });
  }

  /** Leaves a row in another one. It goes back if the gateway does not take it. */
  async function go(path, id, to) {
    held = undefined;
    const rows = placed(app.view(path).items);
    if (!takes(rows, id, to)) return redraw();
    const { drop } = byId(rows, to);
    const mine = moving = { id, to };
    redraw();
    const moved = await edit(drop.path, { ...drop.input, [drop.as]: id });
    if (moved) app.refresh(path);
    if (moving === mine) moving = moved && { ...mine, was: app.view(path).items };
    redraw();
  }

  return {
    takes, placed,
    /** What the screens ask: whether a row can go into another one, whether that one takes it, and to leave it there. */
    screens: {
      canTake: (id) => canTake(shown(), id),
      takes: (id, to) => takes(shown(), id, to),
      moveInto: (id, to) => go(at(), id, to),
    },
    held: () => held,
    /** What the screens draw: the row that the keys have is `held`, and the one where it would go is `aimed`. */
    marked: (rows) => held ? rows.map((one) => one.header ? one : { ...one, held: one.id === held.id, aimed: one.id === held.to }) : rows,
    /** The keys take a row. */
    take(id) { held = { id }; },
    /** @returns {boolean} whether there was one */
    leave() {
      const had = Boolean(held);
      held = undefined;
      return had;
    },
    press(key, { path, rows }) {
      const all = rows.filter(({ id }) => takes(rows, held.id, id));
      const at = all.findIndex(({ id }) => id === held.to);
      if (STEP[key]) held.to = all.at(at < 0 && key === "up" ? -1 : (at + STEP[key]) % all.length)?.id;
      else if (key === "enter" || key === app.master()) void go(path, held.id, held.to);
    },
  };
}
