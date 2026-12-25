/** How the terminal draws what is written, and what there is to choose over it. */
import { paint, wrap } from "./markdown.js";
import { clean, fit } from "./text.js";

const DRAWER_ROWS = 10; // commands or channels that it shows at once

/** What asks for the account that a bot needs. The person writes it where the messages go. */
export function accountRows({ heading, about, label, bot, title, command, connected, problem }, width) {
  const line = "─".repeat(width - 2);
  const texts = heading ? [paint(1, heading), "", about, "", problem ? paint(31, clean(problem)) : paint(90, `Write ${label} and press Enter · Escape cancels`)] : [
    paint(1, `${connected ? "Change" : "Connect"} your ${title} account to talk to @${bot}`),
    "",
    `1. Run this in a terminal of yours:  ${paint(36, command)}`,
    "2. Paste the token here and press Enter. guri saves it encrypted and only uses it for you",
    "",
    problem ? paint(31, clean(problem)) : paint(90, "Tab copies the command · Escape cancels"),
  ];
  return [paint(90, `╭${line}╮`), ...texts.flatMap((text) => wrap(text, width - 4)).map((text) => `${paint(90, "│")} ${fit(text, width - 4)} ${paint(90, "│")}`), paint(90, `╰${line}╯`)];
}

/** The items in a box, around the chosen one if there is one. */
export function drawerRows(items, chosen, room, width) {
  const size = Math.min(items.length, DRAWER_ROWS, room - 2); // without the borders
  const inner = width - 4;
  if (size < 1 || inner < 10) return [];

  const first = Math.max(0, chosen - size + 1);
  const column = Math.max(...items.map(({ title }) => title.length)) + 2;
  const line = "─".repeat(width - 2);
  const rows = items.slice(first, first + size).map(({ title, help }, i) => {
    const text = fit(clean(title).padEnd(column) + clean(help), inner);
    const inside = first + i === chosen ? paint(7, ` ${text} `) : ` ${text.slice(0, column)}${paint(90, text.slice(column))} `;
    return paint(90, "│") + inside + paint(90, "│");
  });
  return [paint(90, `╭${line}╮`), ...rows, paint(90, `╰${line}╯`)];
}

/**
 * The rows of the input, and where the cursor goes.
 * @param {string} label
 * @param {string} line
 * @param {number} cursor
 * @param {number} width
 */
export function inputRows(label, line, cursor, width) {
  const rows = [label];
  const start = Bun.stringWidth(label);
  const indent = start <= width / 2 ? start : 0;
  let column = start;
  let at = 0;
  let place;

  function next() {
    rows.push(" ".repeat(indent));
    column = indent;
  }

  for (const { segment } of new Intl.Segmenter().segment(line)) {
    const size = Bun.stringWidth(segment);
    if (column + size > width || (at >= cursor && column >= width)) next();
    if (!place && at >= cursor) place = { row: rows.length - 1, column };
    if (segment === "\n") next();
    else {
      rows[rows.length - 1] += segment;
      column += size;
    }
    at += segment.length;
  }
  if (!place && column >= width) next();
  return { rows, place: place ?? { row: rows.length - 1, column } };
}
