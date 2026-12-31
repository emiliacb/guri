/** How wide each side is, and which ones are always there. */
import { besideText, widthsOf } from "guri/ui";
import { COLUMN, LEAST } from "./column.js";

const SIDES = ["left", "column", "right"];
const STEP = 2; // columns that a key moves the edge of a sidebar
const COLUMNS = { left: { least: 16, first: 24, most: 48 }, right: { least: 22, first: 30, most: 60 }, center: 50, column: { least: 16, first: COLUMN, most: 48 }, titles: 0, text: LEAST }; // of the sidebars and the column, and what they leave to the conversation
const WIDE = { left: 90, right: 120 }; // columns from which each sidebar is always there, and not only while it has the keys

/** @param {any} options `asked` is the width that the person gave to each one */
export function createSideWidths({ state, navigation, asked, save, redraw }) {
  const { stdout } = process;
  const fits = (where) => (stdout.columns || 80) >= WIDE[where];
  const isBare = (where) => !navigation.parts.now()[where].length;
  /** Whether a side is always there, next to the conversation. One without any part leaves its place to it. */
  const isBeside = (where) => fits(where) && !state.hidden[where] && !isBare(where);
  /** One that is over the conversation leaves nothing to it. */
  const widthOf = (where) => where === "column" ? besideText(COLUMNS, asked, (stdout.columns || 80) - taken("left") - taken("right")).column : widthsOf(COLUMNS, asked, isBeside(where) ? stdout.columns || 80 : Infinity, { left: isBeside("left"), right: isBeside("right") })[where];
  const taken = (where) => isBeside(where) ? widthOf(where).now : 0;
  const focusedSide = () => SIDES.find((where) => navigation.sidebar(where).focused);

  /** As wide as it is asked for, if it can be. False if it already was. */
  function widenTo(where, wanted) {
    const { least, now, most } = widthOf(where);
    const width = Math.max(least, Math.min(wanted, most));
    if (width === now) return false;
    asked[where] = width;
    return true;
  }

  /** With a key. */
  function widen(where, step) {
    widenTo(where, widthOf(where).now + step * STEP);
    save({ widths: asked });
  }

  /** Shows or hides a side. Without room it is only seen while it has the keys. */
  function toggle(where) {
    if (isBare(where)) state.hidden[where] = false;
    else if (fits(where)) state.hidden[where] = !state.hidden[where];
    if (state.hidden[where] || focusedSide() === where) navigation.close();
    else if (!fits(where) || isBare(where)) navigation.enter(where);
    redraw();
  }

  return { focusedSide, isBeside, taken, toggle, widen, widenTo, widthOf };
}
