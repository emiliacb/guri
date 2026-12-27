/**
 * The parts of the sidebars of a person, in every UI: where they are now, also while the keys carry one, and what can be done with each one. How they are kept is
 * in arrangement.js. The browser loads this file too.
 */
import { arranged, changeTo, changed, frontOf, moved, saysOf, sidePartsOf, spotOf, spotsFor, without } from "./arrangement.js";
import { ACROSS, STEP } from "./keys.js";
import { inGroups } from "./options.js";
import { byId } from "./view.js";

const OTHER = { left: "right", right: "left" };
const same = (a, b) => a.side === b.side && a.i === b.i && Boolean(a.join) === Boolean(b.join);

/**
 * @param {object} options
 * @param {any} options.app
 * @param {(path: string, input: object) => Promise<any>} options.edit
 * @param {() => void} options.redraw
 * @param {(did: { text: string, undo?: () => void }) => void} [options.told] says for a moment what was done, with what takes it back
 * @param {(id: string) => any[]} [options.adds] the options of a part that make something new in it
 */
export function createParts({ app, edit, redraw, told = () => {}, adds = () => [] }) {
  let local; // what the person chose here, until the gateway says it too
  let asked = 0; // how many changes are on their way
  let before; // what the gateway had said when the last one was answered
  let carried; // the part that the keys have, by its `id`, and the spot that it would go `to`

  const saved = () => app.me().sidebars;
  const all = () => sidePartsOf(app.views());
  const titleOf = (id) => byId(all(), id).title;
  function places() {
    if (local && !asked && saved() !== before) local = undefined;
    return arranged(local ?? saved()?.places, all());
  }
  /** With the part that the keys carry where it would go. */
  const now = () => carried ? moved(places(), carried.id, carried.to) : places();

  function send(path, input, next) {
    local = next;
    asked++;
    redraw();
    edit(path, input).then((output) => {
      asked--;
      before = saved();
      if (!output || JSON.stringify(arranged(before?.places, all())) === JSON.stringify(local)) local = undefined; // it failed, or it was said already
      redraw();
    });
  }
  const change = (input) => send("PATCH /sidebars", input, changed(places(), input));
  const replace = (next) => send("PUT /sidebars", next ? { places: next } : {}, next ?? arranged(undefined, all()));

  /** Takes a part to a spot, and says it. */
  function put(id, spot) {
    const was = places();
    if (same(spot, spotOf(was, id))) return;
    const input = changeTo(was, id, spot);
    change(input);
    const after = JSON.stringify(places());
    // Another screen can have changed the rest since then, and that stays.
    const undo = () => JSON.stringify(places()) === after ? replace(was) : change(changeTo(places(), id, spotOf(was, id)));
    told({ text: `${titleOf(id)}: ${saysOf(was, id, spot, titleOf)}`, undo });
  }

  function reset() {
    const was = places();
    replace();
    told({ text: "The sidebars are as at first", undo: () => replace(was) });
  }

  const resetOption = { title: "Put all as at first", is: "reset", run: reset };
  /** What shows again each part that is hidden, at the end of a side. */
  const shows = (side) => places().hidden.flat().map((id) => ({ title: `Show ${titleOf(id)}`, is: "show", part: id, run: () => put(id, { side, i: places()[side].length }) }));

  /** What can be done with a part. */
  function options(id) {
    const now = places();
    const { side, i, join } = spotOf(now, id);
    if (side === "hidden") return [shows("left")];
    const rest = without(now, id)[side];
    const to = (title, is, spot) => ({ title, is, run: () => put(id, spot) });
    const near = join ? undefined : [i - 1, i].find((at) => rest[at]);
    const other = OTHER[side];
    return inGroups([
      adds(id),
      [
        i > 0 && to("Move up", "up", { side, i: i - 1 }),
        i < now[side].length - 1 && to("Move down", "down", { side, i: i + 1 + (join ? 1 : 0) }),
        near !== undefined && to(`Together with ${titleOf(frontOf(rest[near], now))}`, "together", { side, i: near, join: true }),
        join && to("On its own", "alone", { side, i: i + 1 }),
        to(`To the ${other} sidebar`, other, { side: other, i: now[other].length }),
        to("Hide", "hide", { side: "hidden", i: now.hidden.length }),
        now.rows[id] && { title: "Fit its height", is: "fit", run: () => change({ part: id, rows: null }) },
      ],
      [...shows(side), resetOption],
    ]);
  }

  /** What puts a channel in the favorites, or takes it out. */
  function favorite(channel) {
    const isOne = saved()?.favorites.includes(channel);
    return { title: isOne ? "Remove from favorites" : "Add to favorites", is: "favorite", run: () => edit("PATCH /channels/:channel", { channel, favorite: !isOne }) };
  }

  return {
    all, now, places, favorite, titleOf, put, change, options, resets: resetOption,
    /** What can go in a sidebar that has nothing. */
    door: (side) => inGroups([shows(side), [resetOption]]),
    carried: () => carried,
    /** The keys take a part, to choose its spot with the arrows. */
    take(id) {
      carried = { id, to: spotOf(places(), id) };
      return `${titleOf(id)} is taken. Up and Down move it, Left and Right change the sidebar, Enter leaves it, Escape cancels.`;
    },
    /** @returns {string | undefined} where an arrow took it, in words, or nothing if the key is not for that */
    step(key) {
      const spots = spotsFor(places(), carried.id);
      const at = spots.findIndex((one) => same(one, carried.to));
      if (STEP[key]) carried.to = spots[Math.max(0, Math.min(spots.length - 1, at + STEP[key]))];
      else if (!ACROSS[key]) return undefined;
      else if (carried.to.side !== key) carried.to = spots.find(({ side }) => side === key);
      return saysOf(places(), carried.id, carried.to, titleOf);
    },
    /** Leaves it where it is seen, or where it was if it `cancels`. */
    leave(cancels) {
      const { id, to } = carried;
      carried = undefined;
      if (!cancels) put(id, to);
    },
  };
}
