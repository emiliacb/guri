/** The chooser of a color: one surface with all of them, and the one that is chosen, on the little animal of its person if it is of one. */
import { HUES, VEIL, placeOf, shadeAt, snapped, stepIn } from "guri/ui";
import { CORNER, FLOATING, animal, away, button, col, row } from "./elements.js";

const [WIDTH, HEIGHT, HANDLE, RING] = [238, 148, 18, 20];
const stops = (...all) => all.map(([at, color, opacity = 1]) => `<stop offset="${at}" stop-color="${color}" stop-opacity="${opacity}"/>`).join("");
const SURFACE = `<svg xmlns="http://www.w3.org/2000/svg" width="${2 * WIDTH}" height="${2 * HEIGHT}"><defs><linearGradient id="hues">${stops(...HUES.map((color, i) => [i / (HUES.length - 1), color]))}</linearGradient><linearGradient id="light" x2="0" y2="1">${stops([0, "#fff", VEIL], [0.5, "#fff", 0])}</linearGradient><linearGradient id="dark" x2="0" y2="1">${stops([0.5, "#000", 0], [1, "#000", VEIL])}</linearGradient></defs>${["hues", "light", "dark"].map((id) => `<rect width="100%" height="100%" fill="url(#${id})"/>`).join("")}</svg>`;

export function createShades() {
  let open; // whose color it is if it is of somebody, the `key` that it goes next to, the place that is chosen, what `sees` each one that the person goes through, what saves it, and what is done if they leave it

  function go(place) {
    open.place = place;
    open.sees?.(shadeAt(place));
  }

  const does = {
    close() {
      const { leaves } = open;
      open = undefined;
      leaves?.();
    },
    step: (arrow) => go(stepIn(open.place, arrow)),
    save() {
      const { place, save } = open;
      open = undefined;
      save(shadeAt(place));
    },
  };

  return {
    isOpen: () => Boolean(open),
    open({ color, ...given }) { open = { ...given, place: placeOf(color) }; },
    act: (what, ...given) => open && does[what](...given),
    /** Where the mouse is on the surface. */
    pull({ step, at }) { if (open && step !== "back") go(snapped(at)); },
    keys: () => ({ escape: ["set", "shades", "close"], enter: ["set", "shades", "save"], ...Object.fromEntries(["up", "down", "left", "right"].map((arrow) => [arrow, ["set", "shades", "step", arrow]])) }),
    tree() {
      const { who, key, place: [across, down] } = open;
      const color = shadeAt(open.place);
      const box = { w: WIDTH, h: HEIGHT, radius: CORNER.small };
      return [away(key, ["set", "shades", "close"]),
        col({ key: "shades", pad: 11, gap: 10, radius: CORNER.large, fill: "floating", border: "line", shadow: FLOATING, over: { key, side: "bottom", align: "end", gap: 4 }, enter: "menu", role: "dialog", label: "Choose a color" },
          col({ key: "shade surface", ...box, pull: ["shade"], aims: true, role: "slider", label: `Color: ${color}` }, { t: "image", name: "shades", svg: SURFACE, maxw: WIDTH, maxh: HEIGHT, ...box },
            col({ pin: [down * HEIGHT - RING / 2, null, null, across * WIDTH - RING / 2], w: RING, h: RING, center: true, middle: true, radius: RING / 2, round: true, fill: "#000000/30" }, col({ w: HANDLE, h: HANDLE, radius: HANDLE / 2, round: true, fill: color, border: "#ffffff", thick: 2, shadow: "dot" }))),
          row({ w: WIDTH, between: true }, who ? animal(who, color, 34) : col({}), button("Save", ["set", "shades", "save"], "primary", { small: true, key: "save the color" })))];
    },
  };
}
