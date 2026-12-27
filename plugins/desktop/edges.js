/** The edge of each sidebar, which the mouse pulls. */
import { PIXELS, widthsOf } from "guri/ui";

/**
 * @param {{ window: any, saved: any, save: (changes: any) => void }} options `saved` is what was there the last time that guri was open
 */
export function createEdges({ window, saved, save }) {
  const asked = { ...saved.widths };
  let widths;
  let from; // how wide it was when the mouse took it, and what was asked for then

  return {
    /** @param {{ left: boolean, right: boolean }} seen the ones beside the conversation */
    follow(seen) { widths = widthsOf(PIXELS, asked, window.width, seen); },
    width: (where) => widths[where].now,
    /** @param {{ step: string, by: number, clicks: number }} how the program says: down, move, up, or back if the system took the mouse away */
    pull(where, { step, by, clicks }) {
      const { least, now, most } = widths[where];
      if (step === "down") from = { now, asked: asked[where] };
      if (step === "down" && clicks === 2) asked[where] = undefined;
      else if (step === "move" && by) asked[where] = Math.max(least, Math.min(from.now + (where === "left" ? by : -by), most));
      else if (step === "back") asked[where] = from.asked;
      else if (step === "up") save({ widths: asked });
    },
  };
}
