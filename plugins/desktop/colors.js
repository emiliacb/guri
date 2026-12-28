/** The colors of the window, which come out of the three that a person has. */
import { colorsIn, paletteOf } from "guri/ui";

export function wear(window, colors) {
  const next = JSON.stringify(colors ?? null);
  if (window.look !== next) window.send({ theme: paletteOf(colors) });
  window.look = next;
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
