/** The colors of the window, which come out of the three that a person has. */
import { colorsIn, paletteOf } from "guri/ui";

let look, theme; // the last ones, because every drawing asks for them

export function wear(window, colors) {
  const next = JSON.stringify(colors ?? null);
  if (next !== look) [look, theme] = [next, paletteOf(colors)];
  window.wear(theme);
}

/** Wears the ones of who is here, which are also kept for the door the next time. */
export function createWear({ app, window, saved, save }) {
  let kept = JSON.stringify(saved.colors);
  return () => {
    const { name, colors } = app.me();
    if (!name) return;
    wear(window, colorsIn(app));
    if (!app.tried && kept !== (kept = JSON.stringify(colors))) save({ colors });
  };
}
