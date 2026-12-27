/** A row of a sidebar that the mouse takes to another place of its part: a channel, a conversation with somebody or a favorite. */
import { ROW, SPACE } from "./elements.js";

const LEAST = 4; // points, before it is not a click
const MIDDLE = ROW / 2;

/** Whether the person gives it its place. */
export const hasPlace = (row) => row.apart === "favorite" || !(row.does || row.apart || row.header || row.back || row.bottom || row.part || row.view || row.naming);

/** @param {{ sidebar: (side: string) => any, click: (side: string, id: any, how: { index: number }) => void }} navigation */
export function createShift(navigation) {
  let carried; // the row by its `id`, how far `by` it is, and the `next` one if it is left there, or the `last` one that it goes after

  function follow(side, id, by) {
    const rows = navigation.sidebar(side).groups.map((group) => group.rows).find((all) => all.some((row) => row.id === id)) ?? [];
    const middle = (row) => rows.indexOf(row) * (ROW + SPACE) + MIDDLE;
    const all = rows.filter(hasPlace);
    const own = all.find((row) => row.id === id);
    carried = undefined;
    if (!own) return; // it went away
    const [mine, first, last] = [own, all[0], all.at(-1)].map(middle);
    const next = Math.abs(by) < MIDDLE ? own : all.find((row) => row !== own && middle(row) > mine + by);
    carried = { id, by: Math.max(first - mine, Math.min(last - mine, by)), next: next?.id, last: all.at(-1).id }; // out of the part it is not seen
  }

  function drop(side, { id, next, last }) {
    const { rows } = navigation.sidebar(side);
    const at = rows.findIndex((row) => row.id === (next ?? last));
    if (at >= 0) navigation.click(side, id, { index: next === undefined ? at + 1 : at });
  }

  return {
    /** How a row is drawn meanwhile: how far it is `carried`, and the end that is `marked` with a line. */
    of({ id }) {
      if (!carried) return {};
      if (id === carried.id) return { carried: carried.by };
      return { marked: carried.next === id ? "before" : carried.next === undefined && carried.last === id ? "after" : undefined };
    },
    /** @param {{ step: string, down: number }} how the program says: down, move, up, or back if the system took the mouse away */
    move(side, id, { step, down }) {
      if (step === "move" && (carried || Math.abs(down) > LEAST)) follow(side, id, down);
      if (step === "move") return;
      const left = carried;
      carried = undefined;
      if (step === "up" && left) drop(side, left);
    },
  };
}
