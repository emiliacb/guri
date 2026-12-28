/** The row over all the rest, with the workspaces of the person in their order. With only one there is no row. */
import { rowOf } from "./hits.js";
import { paint } from "./markdown.js";
import { clean, short } from "./text.js";

const NAME = 24;
const SHORTCUTS = 9; // Alt and a number, because a terminal does not get the main key with one

export const barRow = (list, front, go) => rowOf(...list.flatMap(({ name, address }, i) => [
  { text: paint(address === front ? 7 : 90, ` ${i < SHORTCUTS ? `${i + 1} ` : ""}${short(clean(name), NAME)} `), run: () => go(address) }, " ",
]));
