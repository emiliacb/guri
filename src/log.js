/**
 * The log of a message, a page, a channel or an agent on the screen: which changes are open, and which of their folded lines. The browser loads this file too.
 */
import { withoutIds } from "./blocks.js";
import { changesOf } from "./changes.js";
import { compared, isChange, placesOf } from "./compare.js";

/** The stop of a part of a change. */
export const partId = (id, part) => `part ${id} ${part}`;

/** @param {{ changes: any, choose: (id: any) => void, comparesTexts?: boolean, called: (name: string, at: number) => string }} options `changes` is what createChanges() has, `choose` takes the keys to a stop, and `comparesTexts` is whether the screen draws what changed in a text line by line, and `called` gives the name that is shown of who changed it */
export function createLog({ changes, choose, comparesTexts, called }) {
  const unfolded = new Set(); // the changes that say what there was before
  const opened = new Set(); // the stops of their folded lines that are seen
  const known = new Map(); // by the change, because the screens ask at each key

  function differences(id, { before, after }) {
    const last = known.get(id);
    if (last?.texts.before !== before || last.texts.after !== after) known.set(id, { texts: { before, after }, is: compared(before, after) });
    const { is } = known.get(id);
    return { ...is, opened: is.parts.flatMap((_, part) => opened.has(partId(id, part)) ? [part] : []) };
  }

  return {
    clear() {
      for (const all of [unfolded, opened, known]) all.clear();
    },

    /** What the screens draw, of kind `log`. In a row, `opens` is whether it says more, and `changes` what changed in its text while it is `open`: what compared() says, and the numbers of the folded parts that were opened. */
    shown(place, now) {
      const { log, error } = changes.of(place) ?? {};
      const rows = changesOf(log ?? [], now, place.restore && withoutIds, comparesTexts, called).map(({ texts, ...one }) => {
        const open = unfolded.has(one.id);
        return { ...one, open, opens: Boolean(texts || one.versions.length), changes: open && texts ? differences(one.id, texts) : undefined, restores: Boolean(open && place.restore && one.before) };
      });
      return { kind: "log", title: place.title, rows, note: error || (!log ? "…" : rows.length ? "" : "Nothing was changed yet."), failed: Boolean(error) };
    },

    stops: ({ rows }, restore) => rows.flatMap(({ id, open, opens, before, restores, changes: its }) => {
      const back = restores ? [{ title: "restores what it said before", key: "r", run: () => restore(before) }] : [];
      const places = its ? placesOf(its.parts, its.opened) : [];
      const after = (part) => partId(id, places.find((one) => one > part) ?? places[0]);
      return [
        { id, does: [...(opens ? [{ title: open ? "hides what it had" : "shows what it had before", run: () => { if (!unfolded.delete(id)) unfolded.add(id); } }] : []), ...back] },
        ...places.map((part) => ({ id: partId(id, part), does: [isChange(its.parts[part]) ? { title: "goes to the next one", run: () => choose(after(part)) } : { title: "shows them", run() {
          opened.add(partId(id, part));
          choose(places.length > 1 ? after(part) : id);
        } }, ...back] })),
      ];
    }),
  };
}
