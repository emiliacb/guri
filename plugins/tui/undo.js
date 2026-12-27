/** What was just done with the sidebars, in the line below, and what takes it back while it is there. */
const FOR_MS = 8_000;

/** @param {() => void} redraw */
export function createUndo(redraw) {
  let last;

  function forget() {
    clearTimeout(last?.timer);
    last = undefined;
    redraw();
  }

  return {
    /** For createNavigation(). */
    told(did) {
      clearTimeout(last?.timer);
      last = { ...did, timer: setTimeout(forget, FOR_MS) };
      redraw();
    },
    now: () => last,
    /** @returns {boolean} whether there was something to take back */
    run() {
      const { undo } = last ?? {};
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
  const hints = navigation.hints();
  if (!says) return hints;
  // The keys that end it go first, because on a narrow screen not all of them fit.
  const taken = `${hints.part} is taken`;
  return { ...hints, info: "", ways: hints.ways.toSorted((a, b) => Number(!a.key) - Number(!b.key)), part: says.startsWith(taken) ? taken : `${hints.part}: ${says}` };
}
