/** How the terminal draws what is written, and what there is to choose over it. */
import { marked } from "guri/ui";
import { rowOf, textOf } from "./hits.js";
import { paint, wrap } from "./markdown.js";
import { clean, fit, short } from "./text.js";

const DRAWER_ROWS = 10; // commands or channels that it shows at once

/**
 * What asks for the account that a bot needs. The person writes it where the messages go.
 * @param {any} asked what navigation.asking() says
 * @param {number} width
 * @param {(key: string) => void} press what a click on the name of a key does
 */
export function accountRows({ heading, about, label, bot, title, command, connected, problem }, width, press) {
  const line = "─".repeat(width - 2);
  const room = width - 4;
  const texts = heading ? [paint(1, heading), "", about, ""] : [
    paint(1, `${connected ? "Change" : "Connect"} your ${title} account to talk to @${bot}`),
    "",
    `1. Run this in a terminal of yours:  ${paint(36, command)}`,
    "2. Paste the token here and press Enter. guri saves it encrypted and only uses it for you",
    "",
  ];
  const keys = [heading ? [undefined, `Write ${label} and press Enter`] : ["tab", "Tab copies the command"], ["escape", "Escape cancels"]].map(([key, text]) => ({ text: paint(90, fit(text, Math.min(room, text.length))), run: key && (() => press(key)) }));
  const isWide = keys.map(({ text }) => Bun.stringWidth(text) + 3).reduce((a, b) => a + b) <= room;
  const last = isWide ? [keys.flatMap((key, i) => [...(i ? [paint(90, " · ")] : []), key])] : keys.map((key) => [key]);
  const boxed = (...parts) => {
    const row = rowOf(...parts);
    return rowOf(`${paint(90, "│")} `, row, `${" ".repeat(Math.max(0, room - Bun.stringWidth(row.text)))} ${paint(90, "│")}`);
  };
  return [paint(90, `╭${line}╮`), ...[...texts, ...(problem ? [paint(31, clean(problem))] : [])].flatMap((text) => wrap(text, room)).map((text) => boxed(text)), ...last.map((parts) => boxed(...parts)), paint(90, `╰${line}╯`)];
}

/**
 * The items in a box, around the chosen one if there is one.
 * @param {{ title: string, help: string, header?: boolean }[]} items
 * @param {number} chosen
 * @param {number} room rows
 * @param {number} width
 * @param {{ pick: (index: number) => void, move: (step: number) => void }} on
 */
export function drawerRows(items, chosen, room, width, on) {
  const size = Math.min(items.length, DRAWER_ROWS, room - 2); // without the borders
  const inner = width - 4;
  if (size < 1 || inner < 10) return [];

  const first = Math.max(0, chosen - size + 1);
  const column = Math.min(Math.max(...items.map(({ title }) => title.length)) + 2, Math.max(20, Math.floor(inner * 0.6)));
  const line = "─".repeat(width - 2);
  const rows = items.slice(first, first + size).map(({ title, help, header, marks }, i) => {
    /** With the words that were looked for underlined. */
    const lit = (said) => marked(said, marks).map(([part, isMarked]) => isMarked ? `\x1b[4m${part}\x1b[24m` : part).join("");
    const text = fit(fit(clean(title), column - 2) + "  " + clean(help), inner);
    const inside = first + i === chosen || header ? paint(header ? 1 : 7, ` ${lit(text)} `) : ` ${lit(text.slice(0, column))}${paint(90, lit(text.slice(column)))} `;
    return rowOf({ text: paint(90, "│") + inside + paint(90, "│"), run: () => on.pick(first + i), wheel: on.move, keeps: true });
  });
  return [paint(90, `╭${line}╮`), ...rows, paint(90, `╰${line}╯`)];
}

/**
 * What a chat asks, over the input.
 * @param {any} asked what createQuestion() has in shown()
 * @param {number} width
 * @param {number} room rows
 * @param {(index: number) => void} pick
 */
export function questionRows({ text, why, many, failed, step, choices, chosen }, width, room, pick) {
  const inner = width - 4;
  if (inner < 10) return [];
  const line = "─".repeat(width - 2);
  const boxed = (row) => rowOf(paint(90, "│ "), row, " ".repeat(Math.max(0, inner - Bun.stringWidth(textOf(row)))), paint(90, " │"));
  const says = [...wrap(`${step && `${step} · `}${clean(text)}`, inner).map((row) => paint(failed ? 31 : 1, row)), ...(why ? wrap(clean(why), inner).map((row) => paint(90, row)) : [])];
  const answers = choices.flatMap(({ number, title, note, picked }, i) => {
    if (!number) return [];
    const mark = many ? (picked ? "[x] " : "[ ] ") : picked ? "✓ " : "";
    const name = short(`${number} ${mark}${clean(title)}`, inner);
    const rest = fit(note ? `  ${clean(note)}` : "", inner - Bun.stringWidth(name));
    return [{ text: i === chosen ? paint(7, name + rest) : name + paint(90, rest), run: () => pick(i) }];
  });
  const others = choices.flatMap(({ number, title }, i) => number ? [] : ["  ", { text: paint(i === chosen ? 7 : "4;90", title), run: () => pick(i) }]).slice(1);
  const below = [...answers.map((answer) => rowOf(answer)), ...(others.length ? [rowOf(...others)] : [])];
  return [paint(90, `╭${line}╮`), ...[...says.slice(0, Math.max(1, room - 2 - below.length)), ...below].map(boxed), paint(90, `╰${line}╯`)];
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
