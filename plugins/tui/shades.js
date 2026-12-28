/** All the colors to choose one, as cells that the arrows and the mouse go through, with the name that takes it over them, or the color itself. */
import { placeOf, shadeAt } from "guri/ui";
import { codeOf } from "./colors.js";
import { rowOf } from "./hits.js";
import { paint } from "./markdown.js";
import { tint } from "./text.js";

const [ACROSS, DOWN] = [24, 7]; // cells
const ARROWS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

export const colorAt = ([x, y]) => shadeAt([x / ACROSS, y / (DOWN - 1)]);
const inside = (n, size) => Math.max(0, Math.min(size - 1, n));

/** The cell that is closest to a color. */
export function cellOf(color) {
  const [across, down] = placeOf(color);
  return [Math.round(across * ACROSS) % ACROSS, Math.round(down * (DOWN - 1))];
}

/** What a key does: an arrow goes to another cell, and Enter gives the color. */
export function pressShade({ cell: [x, y], done, move }, key) {
  if (key === "enter") return done(colorAt([x, y]));
  const [across, down] = ARROWS[key] ?? [0, 0];
  move([inside(x + across, ACROSS), inside(y + down, DOWN)]);
}

/** @returns {import("./hits.js").Row[]} */
export function shadeRows({ cell: [x, y], who, move }, room, height) {
  const isWide = room > ACROSS * 2;
  const size = Math.max(1, Math.min(DOWN, height - 2));
  const first = Math.max(0, Math.min(y - Math.floor(size / 2), DOWN - size));
  const cells = Array.from({ length: size }, (_, i) => rowOf(" ", ...Array.from({ length: ACROSS }, (_, column) => {
    const cell = [column, first + i];
    const isChosen = column === x && first + i === y;
    const mark = isChosen ? isWide ? "[]" : "+" : isWide ? "  " : " ";
    return { text: paint(`${codeOf(colorAt(cell), true) ?? 0};1;${first + i < DOWN / 2 ? 30 : 97}`, mark), run: () => move(cell) };
  })));
  return [` ${tint(colorAt([x, y]), who ? `@${who}` : `● ${colorAt([x, y])}`)}`, "", ...cells];
}
