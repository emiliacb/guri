/** The column at the left of what is in the center: the filters of a board, or the places around what is open. */
import { CORNER, SPACE, col, icon, row, text } from "./elements.js";
import { bodyOf } from "./sides.js";

export const COLUMN = 248;
const LEAST = 320; // of what is beside it
const SLIDES_MS = 200; // what motion.rs says that it takes
const STILL = { of: () => undefined }; // the mouse takes nothing from here

/** Whether there is room for it and for what is beside it. */
export const hasRoom = (room) => room >= COLUMN + LEAST;

/** Puts it beside something, or over it where there is no room. */
export function createColumn() {
  let was; // what it was beside, and whether it was open
  let slides = 0; // until when it comes or goes

  /**
   * @param {string} id another one for each thing that has a column
   * @param {{ isOpen: boolean, room: number, draw: (room: number) => any, inside: () => any[] }} what `draw` gives what is beside it, as wide as it can be, and `inside` what it has
   */
  return (id, { isOpen, room, draw, inside }) => {
    if (was?.id === id && was.isOpen !== isOpen) slides = performance.now() + SLIDES_MS;
    was = { id, isOpen };
    const there = performance.now() > slides;
    const by = isOpen && hasRoom(room) ? COLUMN : 0;
    return row({ key: `with column ${id}`, grow: 1, basis: 0, wide: true, middle: false, cuts: there, clips: true },
      col({ key: "beside the column", grow: 1, basis: 0, shrink: true, tall: true, x: by, lasts: SLIDES_MS, pr: by }, draw(room - by)),
      isOpen && col({ key: "column", pin: [0, null, 0, 0], w: COLUMN, enter: "left", there, fill: "back", sides: [0, 1, 0, 0], ...(!by && { shadow: [8, 30, 0.14, 0.5] }) },
        col({ key: "column list", scroll: "y", grow: 1, basis: 0, wide: true, pl: 10, pr: 11, pt: 10, pb: 20 }, inside())));
  };
}

/** What shows and hides it, in the header. */
export const columnButton = (key, { title, image, isOpen, isShort, label = title, action, ...props }, before, after) => row({ key, h: 32, px: 10, gap: 8, radius: CORNER.medium, group: true, hover: isOpen ? "selected" : "hover", ...(isOpen && { fill: "selected" }), role: "button", label, expanded: isOpen, do: action, ...props }, before,
  icon(image, { size: 16, color: isOpen ? "text" : "quiet", lit: "text" }), !isShort && text(title, { color: isOpen ? "text" : "quiet", lit: "text" }), after);

/** The rows of the places around what is open. @param {any} list what navigation.sidebar() says of the column */
export const placesRows = (app, list, width = COLUMN) => list.groups.map((group) => col({ key: `places ${group.front}`, gap: SPACE, wide: true }, bodyOf(app, STILL, group, list, "column", width)));
