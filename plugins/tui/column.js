/** The column at the left of what is in the center: the filters of a board, or the places around what is open. */
import { rowOf, textOf } from "./hits.js";
import { paint } from "./markdown.js";

export const COLUMN = 28; // with the line that separates it
export const LEAST = 44; // of what is beside it

/** Whether there is room for it and for what is beside it. */
export const hasRoom = (width) => width >= COLUMN + LEAST;

/** What shows and hides the one of the filters, in the header. */
export const columnButton = ({ title, isOpen, isShort, isChosen, count, run }) => ({ text: paint(isChosen ? 7 : isOpen || count ? 1 : 90, ` ≡${isShort ? "" : ` ${title}`}${count ? ` ${count}` : ""} `), run });

/** Some rows as the ones of the column, with the line that ends each one. */
export const columnRows = (rows, height) => Array.from({ length: height }, (_, i) => {
  const row = rows[i] ?? "";
  return rowOf(row, " ".repeat(Math.max(0, COLUMN - 1 - Bun.stringWidth(textOf(row)))), paint(90, "│"));
});
