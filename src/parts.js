/**
 * The parts of the sidebars of a person, in every UI: where they are now, also while the keys carry one, and what can be done with each one. How they are kept is
 * in arrangement.js. The browser loads this file too.
 */
import { arranged, changeTo, changed, frontOf, isSame, joins, moved, saysOf, sidePartsOf, spotOf, spotsFor, withOff, without } from "./arrangement.js";
import { ACROSS, STEP } from "./keys.js";
import { inGroups } from "./options.js";
import { byId } from "./view.js";

const OTHER = { left: "right", right: "left" };

/**
 * @param {object} options
 * @param {any} options.app
 * @param {(path: string, input: object) => Promise<any>} options.edit
 * @param {() => void} options.redraw
 * @param {(did: { text: string, undo?: () => void, part?: string }) => void} [options.told] says for a moment what was done, with what takes it back and the `part` that was moved
 * @param {(id: string) => ((before?: number | null) => void) | undefined} [options.favors] what makes the first page of a part a favorite, if it can be one
 * @param {(id: string) => number | undefined} [options.firstOf] the channel of the first page of a part
 * @param {(id: string) => any[]} [options.adds] the options of a part that make something new in it
 */
export function createParts({ app, edit, redraw, told = () => {}, favors = () => undefined, firstOf = () => undefined, adds = () => [] }) {
  let local; // what the person chose here, until the gateway says it too
  let asked = 0; // how many changes are on their way
  let last; // each change waits for the one before, or the gateway could do them in another order
  let before; // what the gateway had said when the last one was answered
  let carried; // the part that the keys or the mouse have, by its `id`, the spot that it would go `to`, and what there `was` when it was taken: what another screen moves waits until it is left

  const saved = () => app.me().sidebars;
  /** The favorites, which are only there: neither in their part nor, for the first page of a wiki, as one. Without Favorites at any side each one is in its part. */
  function favored() {
    const { side } = spotOf(arranged(kept(), sidePartsOf(app.views())), "favorites");
    return side === "hidden" ? [] : saved()?.favorites ?? [];
  }
  const all = () => sidePartsOf(app.views()).filter(({ id }) => !favored().includes(firstOf(id)));
  const titleOf = (id) => byId(all(), id).title;
  function kept() {
    if (local && !asked && saved() !== before) local = undefined;
    return local ?? saved()?.places;
  }
  const places = () => arranged(kept(), all());
  /** With the place of the parts of a plugin that is off, which has to be there when it is on again. */
  const whole = () => arranged(kept(), withOff(kept(), all()));
  /** Whether a part can still be the tab of another one, or there is none that it goes with. */
  const isSeen = (id) => !id || (byId(all(), id) !== undefined && spotOf(places(), id).side !== "hidden");
  /** Whether Favorites has nothing and is where it is at first, where it is not seen. */
  const isUnused = (at) => at.left[at.links.length]?.join() === "favorites" && !(saved()?.favorites ?? []).some((id) => byId(app.places(), id));
  const withoutUnused = (at) => isUnused(at) ? without(at, "favorites") : at;
  /** What there is for a part that is carried. One that can be a favorite sees Favorites also while it is empty. */
  const seenBy = (id, at) => id === "favorites" || favors(id) ? at : withoutUnused(at);
  const spotsOf = (seen, id) => spotsFor(seen, id, Boolean(favors(id)));
  /** What is carried, and what there is without what changed since then. Its plugin can be off now, or the part that it was going with. */
  function carrying() {
    if (carried && !byId(all(), carried.id)) carried = undefined;
    if (!carried) return undefined;
    const seen = seenBy(carried.id, arranged(carried.was, all()));
    if (!spotsOf(seen, carried.id).some((one) => isSame(one, carried.to)) || !isSeen(changeTo(seen, carried.id, carried.to).with)) carried.to = spotOf(seen, carried.id);
    return { ...carried, seen };
  }
  /** A wiki that is carried to Favorites is a favorite, and its part is seen where it was until it is left. */
  const favorsAt = (id, spot, seen) => spot.join && without(seen, id)[spot.side][spot.i].includes("favorites") ? favors(id) : undefined;
  /** With the part that is carried where it would go. */
  function now() {
    const { id, to, seen } = carrying() ?? {};
    return !id ? places() : favorsAt(id, to, seen) ? seen : moved(seen, id, to);
  }

  const textOf = (one) => JSON.stringify(arranged(one, all()));
  function send(path, input, next) {
    local = next;
    asked++;
    redraw();
    const ask = () => edit(path, input);
    last = (asked > 1 ? last.then(ask) : ask()).then((output) => {
      asked--;
      before = saved();
      if (!output || textOf(before?.places) === textOf(local)) local = undefined; // it failed, or it was said already
      redraw();
    });
  }
  const change = (input) => send("PATCH /sidebars", input, changed(whole(), input));
  const replace = (next) => send("PUT /sidebars", next ? { places: next } : {}, next ?? arranged(undefined, all()));

  /** Takes a part to a spot, and says it. */
  function put(id, spot, seen = places()) {
    const { left, links } = without(seen, id);
    if (isUnused({ left, links }) && spot.side === "left" && spot.i === links.length && !spot.link && !spot.join) spot = { side: "left", i: spot.i + 1 }; // over it, it would not be where it is not seen
    if (isSame(spot, spotOf(seen, id))) return;
    const was = kept() && whole();
    const back = changeTo(places(), id, spotOf(places(), id));
    const text = `${titleOf(id)}: ${saysOf(seen, id, spot, titleOf)}`;
    change(changeTo(seen, id, spot));
    const after = textOf(kept());
    function undo() {
      if (textOf(kept()) === after) replace(was);
      else if (byId(all(), id) && isSeen(back.with)) change(back); // another screen changed the rest since then, and that stays
    }
    told({ text, undo, part: id });
  }

  const saysAt = (id, spot, seen) => favorsAt(id, spot, seen) ? "in your favorites" : saysOf(seen, id, spot, titleOf);

  function reset() {
    const was = kept() && whole();
    replace();
    told({ text: "The sidebars are as at first", undo: () => replace(was) });
  }

  const resetOption = { title: "Put all as at first", is: "reset", run: reset };
  /** What shows again each part that is hidden, at the end of a side. */
  const shows = (side) => places().hidden.flat().map((id) => ({ title: `Show ${titleOf(id)}`, is: "show", part: id, run: () => put(id, { side, i: places()[side].length }) }));

  /** What can be done with a part. */
  function options(id) {
    const now = id === "favorites" ? places() : withoutUnused(places());
    const { side, i, join } = spotOf(now, id);
    if (side === "hidden") return [shows("left")];
    const rest = without(now, id)[side];
    const to = (title, is, spot) => ({ title, is, run: () => put(id, spot, now) });
    const near = join ? undefined : [i - 1, i].find((at) => rest[at] && !now.links.includes(rest[at][0]) && joins(id, rest[at]));
    const own = spotsFor(now, id).filter((one) => one.side === side && !one.join);
    const at = own.findIndex((one) => isSame(one, { side, i, link: now.links.includes(id) }));
    const [up, down] = join ? [i > 0 && { side, i: i - 1 }, i < now[side].length - 1 && { side, i: i + 2 }] : [own[at - 1], own[at + 1]];
    const other = OTHER[side];
    return inGroups([
      adds(id),
      [
        up && to("Move up", "up", up),
        down && to("Move down", "down", down),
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
    all, now, places, joins, favored, favorite, titleOf, favors, saysAt, put, change, options, resets: resetOption,
    /** What can go in a sidebar that has nothing. */
    door: (side) => inGroups([shows(side), [resetOption]]),
    carried: carrying,
    /** Whether what is carried would be a favorite. */
    isFavoring() {
      const { id, to, seen } = carrying() ?? {};
      return Boolean(id && favorsAt(id, to, seen));
    },
    /** The keys take a part, to choose its spot with the arrows. */
    take(id) {
      const was = places();
      carried = { id, to: spotOf(seenBy(id, was), id), was };
      return `${titleOf(id)} is taken. Up and Down move it, Left and Right change the sidebar, Enter leaves it, Escape cancels.`;
    },
    /** The mouse says the spot itself. */
    aim(to) { carried.to = to; },
    /** @returns {string | undefined} where an arrow took it, in words, or nothing if the key is not for that */
    step(key) {
      const { id, seen } = carrying();
      const spots = spotsOf(seen, id);
      const at = spots.findIndex((one) => isSame(one, carried.to));
      if (STEP[key]) carried.to = spots[Math.max(0, Math.min(spots.length - 1, at + STEP[key]))];
      else if (!ACROSS[key]) return undefined;
      else if (carried.to.side !== key) carried.to = spots.find(({ side }) => side === key);
      return saysAt(id, carried.to, seen);
    },
    /** Leaves it where it is seen, or where it was if it `cancels`. */
    leave(cancels) {
      const { id, to, seen } = carrying() ?? {};
      carried = undefined;
      if (id && !cancels) (favorsAt(id, to, seen) ?? (() => put(id, to, seen)))(to.before);
    },
  };
}
