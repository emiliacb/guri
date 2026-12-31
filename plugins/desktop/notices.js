/** What is said over the window for a moment, so nothing below it moves. */
import { CORNER, FLOATING, act, button, icon, row, text } from "./elements.js";

const PLACE = { pin: [60, 0, null, 0], center: true };

/** @param {string} words @param {{ isDone: boolean }} how `isDone` whether it says that something was done, and not what went wrong */
export const noticeTree = (words, { isDone }) => row({ key: "notice", ...PLACE, enter: "notice" }, row({ key: "toast", w: 400, pl: 14, pr: 9, py: 11, gap: 9, radius: CORNER.large, middle: false, fill: "floating", border: "line", shadow: FLOATING, role: "status", label: words },
  isDone && row({ pt: 1 }, icon("check", { color: "good" })), text(words, { size: 13.5, wrap: true, grow: 1, basis: 0, shrink: true }), row({ h: 20 }, act("x", "Close", ["quiet"]))));

/** That there is no gateway or no network, if there are words for it. */
export const awayTree = (words, { canRetry }) => words && row({ key: "away", ...PLACE }, row({ pl: 14, pr: canRetry ? 6 : 14, h: 36, gap: 12, radius: CORNER.large, fill: "floating", border: "line", shadow: FLOATING, role: "status", label: words },
  text(words, { size: 13.5, color: "quiet" }), canRetry && button("Retry", ["retry"], "", { small: true })));
