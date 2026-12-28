/** The edge of each sidebar, which the mouse or the keys move. */
import { PIXELS, framed, widthsOf } from "guri/ui";

const STEP = 16; // pixels of a key

/**
 * @param {{ window: any, saved: any, save: (changes: any) => void }} options `saved` is what was there the last time that guri was open
 */
export function createEdges({ window, saved, save }) {
  const asked = { ...saved.widths };
  let widths;
  let beside;
  let from; // how wide it was when the mouse took it, and what was asked for then

  function ask(where, width) {
    const { least, most } = widths[where];
    asked[where] = Math.max(least, Math.min(width, most));
  }

  return {
    /** @param {{ left: boolean, right: boolean }} seen the ones beside the conversation */
    follow(seen) { [beside, widths] = [seen, widthsOf(PIXELS, asked, framed(window.width, seen), seen)]; },
    /** What is left for the conversation. */
    room: () => framed(window.width, beside) - ["left", "right"].reduce((sum, where) => sum + (beside[where] ? widths[where].now : 0), 0),
    width: (where) => widths[where].now,
    widen(where, step) {
      if (!beside[where]) return;
      ask(where, widths[where].now + step * STEP);
      save({ widths: asked });
    },
    /** @param {{ step: string, by: number, clicks: number }} how the program says: down, move, up, or back if the system took the mouse away */
    pull(where, { step, by, clicks }) {
      const { now } = widths[where];
      if (step === "down") from = { now, asked: asked[where] };
      if (step === "back") asked[where] = from.asked;
      else if (clicks === 2) asked[where] = undefined;
      else if (step === "move" && by) ask(where, from.now + (where === "left" ? by : -by));
      if (step === "up") save({ widths: asked });
    },
  };
}
