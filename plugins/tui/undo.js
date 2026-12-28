/** What was just done with the sidebars, in the line below, and what takes it back while it is there. */
const FOR_MS = 8_000;
const SIDES = ["left", "right", "hidden"];

/**
 * @param {() => void} redraw
 * @param {() => any} places where the parts are now
 */
export function createUndo(redraw, places) {
  let last;

  function forget() {
    clearTimeout(last?.timer);
    last = undefined;
    redraw();
  }

  /** Nothing if its plugin is off now. */
  const sideOf = (part) => part && Object.entries(places()).find(([side, groups]) => SIDES.includes(side) && groups.flat().includes(part))?.[0];
  /** What was done, if it still is so: another screen of the person can have taken the part to another side. */
  const now = () => last && sideOf(last.part) === last.side ? last : undefined;

  return {
    /** For createNavigation(). */
    told(did) {
      clearTimeout(last?.timer);
      last = { ...did, side: sideOf(did.part), timer: setTimeout(forget, FOR_MS) };
      redraw();
    },
    /** What to show, unless what the sidebar `says` is newer. */
    now(says) {
      const did = now();
      if (did) did.over ??= says;
      return says && says !== did?.over ? undefined : did;
    },
    /** @returns {boolean} whether there was something to take back */
    run() {
      const { undo } = now() ?? {};
      if (!undo) return false;
      forget();
      undo();
      return true;
    },
    stop: () => clearTimeout(last?.timer),
  };
}

/** What the line below says: where the part that is taken would go, or else what the keys do. */
export function hintsNow(navigation, drag, says) {
  const part = drag.part();
  if (part) return { part: part.says, ways: [{ text: "Escape cancels" }] };
  if (drag.says()) return { part: drag.says(), ways: [{ text: "Escape cancels" }] };
  const hints = navigation.hints();
  if (!says) return hints;
  // The keys that end it go first, because on a narrow screen not all of them fit.
  const taken = `${hints.part} is taken`;
  return { ...hints, info: "", ways: hints.ways.toSorted((a, b) => Number(!a.key) - Number(!b.key)), part: says.startsWith(taken) ? taken : `${hints.part}: ${says}` };
}
