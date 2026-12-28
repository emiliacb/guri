/** The column at the left of what is in the center: the filters of a board, or the places around what is open. */
import { CORNER, FLOATING, SPACE, col, edge, icon, iconButton, row, text } from "./elements.js";
import { bodyOf } from "./sides.js";

const COLUMN = 248; // of the filters
const LEAST = 320; // of what is beside it
const SLIDES_MS = 200; // what motion.rs says that it takes

/** Whether there is room for the filters and for what is beside them. */
const hasRoom = (room) => room >= COLUMN + LEAST;

/** Puts it beside something, or over it where there is no room. */
export function createColumn() {
  let was; // what it was beside, and whether it was open
  let slides = 0; // until when it comes or goes

  /**
   * @param {string} id another one for each thing that has a column
   * @param {{ isOpen: boolean, width?: number, room: number, draw: (room: number) => any, inside: () => any[], corner?: any, menu?: any }} what `draw` gives what is beside it, as wide as it can be, and `inside` what it has. With a `width` it has an edge that the mouse takes, `corner` is over the beginning of what is beside it, and `menu` is open below that
   */
  return (id, { isOpen, width, room, draw, inside, corner, menu }) => {
    if (was?.id === id && was.isOpen !== isOpen) slides = performance.now() + SLIDES_MS;
    was = { id, isOpen };
    const there = performance.now() > slides;
    const wide = width ?? COLUMN;
    const by = isOpen && (width || hasRoom(room)) ? wide : 0;
    return row({ key: `with column ${id}`, grow: 1, basis: 0, wide: true, middle: false, cuts: there, clips: true },
      col({ key: "beside the column", grow: 1, basis: 0, shrink: true, tall: true, x: by, lasts: there ? 0 : SLIDES_MS, pr: by }, draw(room - by), corner),
      isOpen && col({ key: "column", pin: [0, null, 0, 0], w: wide, enter: "left", there, fill: "back", sides: [0, 1, 0, 0], ...(!by && { shadow: [8, 30, 0.14, 0.5] }) },
        col({ key: "column list", scroll: "y", grow: 1, basis: 0, wide: true, pl: 10, pr: 11, pt: 10, pb: 20 }, inside()), width && edge("column")),
      menu);
  };
}

/** What shows and hides the places, in the corner of what they are beside. */
export const listingButton = ({ title }, isOpen) => {
  const label = `${isOpen ? "Hide" : "Show"} the list of ${title}`;
  return row({ key: "listing corner", pin: [8, null, null, 15], pad: 4, radius: CORNER.medium, fill: "back" }, iconButton("tree", label, ["column"], { key: "listing", help: label, expanded: isOpen, color: isOpen ? "text" : "quiet" }));
};

/** The places where they have no room, below their button. A click out of them closes them. */
export const listingMenu = (room, inside) => [
  col({ key: "out of the listing", pin: [0, 0, 0, 0], rest: ["column"] }),
  col({ key: "listing menu", pin: [44, null, null, 19], w: Math.min(300, room - 38), pad: 6, radius: CORNER.large, fill: "raised", border: "line", shadow: FLOATING, enter: "menu" }, col({ key: "column list", scroll: "y", maxh: 420, shrink: true, wide: true }, inside)),
];

/** What shows and hides the one of the filters, in the header. */
export const columnButton = (key, { title, image, isOpen, isShort, label = title, action, ...props }, before, after) => row({ key, h: 32, px: 10, gap: 8, radius: CORNER.medium, group: true, hover: isOpen ? "selected" : "hover", ...(isOpen && { fill: "selected" }), role: "button", label, expanded: isOpen, do: action, ...props }, before,
  icon(image, { size: 16, color: isOpen ? "text" : "quiet", lit: "text" }), !isShort && text(title, { color: isOpen ? "text" : "quiet", lit: "text" }), after);

/** The rows of the places around what is open. @param {any} list what navigation.sidebar() says of the column */
export const placesRows = (app, shift, list, width) => list.groups.map((group) => col({ gap: SPACE, wide: true, ...shift.under([group.front]), key: `places ${group.front}` }, bodyOf(app, shift, group, list, "column", width)));
