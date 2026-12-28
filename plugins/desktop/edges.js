/** The edge of each sidebar and of the column of the center, which the mouse or the keys move. */
import { PIXELS, besideText, framed, widthsOf } from "guri/ui";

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
    follow(seen) {
      const room = framed(window.width, seen);
      const { left, right } = widthsOf(PIXELS, asked, room, seen);
      const { column } = besideText(PIXELS, asked, room - (seen.left ? left.now : 0) - (seen.right ? right.now : 0));
      [beside, widths] = [{ ...seen, column: column.fits }, { left, right, column }];
    },
    width: (where) => widths[where].now,
    /** Whether the column has room beside the text. */
    fits: () => beside.column,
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
      else if (step === "move" && by) ask(where, from.now + (where === "right" ? -by : by));
      if (step === "up") save({ widths: asked });
    },
  };
}
