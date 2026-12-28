/** The colors of the window, which come out of the three that a person has. */
import { paletteOf } from "guri/ui";

let look, theme; // the last ones, because every drawing asks for them

export function wear(window, colors) {
  const next = JSON.stringify(colors ?? null);
  if (next !== look) [look, theme] = [next, paletteOf(colors)];
  window.wear(theme);
}
