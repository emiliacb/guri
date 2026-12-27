/** A row of the left sidebar that the mouse takes to another place, or holds over the title of the private conversations to pin it. */
import { HOLD_MS, canPin } from "guri/ui";
import { heightsOf, placesOf } from "./left.js";

const LEAST = 4; // points, before it is not a click

/** @param {{ navigation: any, redraw: () => void }} options */
export function createShift({ navigation, redraw }) {
  let carried; // the row by its `id`, how far `by` it is, the one that it is `over`, and while it is on the title the `timer` that says if it `pins`
  const places = () => placesOf(navigation.sidebar("left").rows);

  function follow(id, by) {
    const all = places();
    const at = all.findIndex((one) => one.id === id);
    if (at < 0 || all[at].empty) return;
    const { tops, title } = heightsOf(all, navigation.sidebar("left").rows.some(({ back }) => back));
    const middle = ({ top, height }) => top + height / 2;
    const mine = middle(tops[at]) + by;
    const below = tops.findIndex((one, i) => i !== at && middle(one) > mine);
    const { timer, pins } = carried ?? {};
    const isThere = Math.abs(by) < tops[at].height / 2; // still in its own place
    carried = { id, by, over: isThere ? at : below < 0 ? all.length : below, timer, pins };
    const isOver = canPin(all[at]) && !all[at].pinned && mine >= title.top && mine < title.top + title.height;
    if (isOver === Boolean(timer)) return;
    clearTimeout(timer);
    carried.pins = false;
    carried.timer = isOver ? setTimeout(() => { carried.pins = true; redraw(); }, HOLD_MS) : undefined;
  }

  function drop(id) {
    const { over, pins } = carried;
    const { rows } = navigation.sidebar("left");
    const next = places()[over];
    navigation.click("left", id, { pins, index: next ? rows.indexOf(next) : rows.length });
  }

  return {
    now: () => carried,
    /** @param {{ step: string, down: number }} how the program says: down, move, up, or back if the system took the mouse away */
    move(id, { step, down }) {
      if (step === "move" && (carried || Math.abs(down) > LEAST)) follow(id, down);
      if (step === "up" && carried) drop(id);
      if (step === "move") return;
      clearTimeout(carried?.timer);
      carried = undefined;
    },
  };
}
