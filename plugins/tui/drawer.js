/** How the terminal draws what is written, and what there is to choose over it. */
import { marked, operatorText } from "guri/ui";
import { rowOf, textOf } from "./hits.js";
import { paint, wrap } from "./markdown.js";
import { clean, fit, short } from "./text.js";

const DRAWER_ROWS = 10; // commands or channels that it shows at once
const CHOOSER = 48; // columns of one with its own field

/**
 * What asks for the account that a bot needs. The person writes it where the messages go.
 * @param {any} asked what navigation.asking() says
 * @param {number} width
 * @param {(key: string) => void} press what a click on the name of a key does
 */
export function accountRows({ heading, about, label, called, title, command, connected, problem }, width, press) {
  const line = "─".repeat(width - 2);
  const room = width - 4;
  const texts = heading ? [paint(1, heading), "", about, ""] : [
    paint(1, `${connected ? "Change" : "Connect"} your ${title} account to talk to ${clean(called)}`),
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
 * The operators of a search that are complete, in as many rows as they need. A click takes one away.
 * @param {{ name: string, value: string }[]} pieces
 * @param {number} width
 * @param {(at: number) => void} drop
 */
export function pieceRows(pieces, width, drop) {
  const rows = [];
  let used = width;
  pieces.forEach((piece, at) => {
    const text = paint(7, ` ${short(clean(operatorText(piece)), width - 4)} × `);
    const size = Bun.stringWidth(text);
    if (used + size + 1 > width) [used] = [0, rows.push([])];
    rows.at(-1).push({ text, run: () => drop(at), keeps: true }, " ");
    used += size + 1;
  });
  return rows.map((parts) => rowOf(...parts));
}

const STAYS = { keeps: true, run() {} }; // without them a click there closes the box

/**
 * The items in a box, around the chosen one if there is one. The ones that write an operator are together in one row.
 * @param {{ title: string, help: string, header?: boolean }[]} items
 * @param {number} chosen
 * @param {number} room rows
 * @param {number} whole columns
 * @param {{ pick: (index: number) => void, move: (step: number) => void }} on
 * @param {(columns: number) => string} [field] where it is looked for, at the end of the same box, which is then narrower
 */
export function drawerRows(items, chosen, room, whole, on, field) {
  const width = field ? Math.min(CHOOSER, whole) : whole;
  const inner = width - 4;
  const lines = []; // the items of each row
  let used = inner;
  items.forEach(({ id, title, writes }, i) => {
    if (id === "filters") return; // the row says what they are
    const size = writes ? Bun.stringWidth(title) + 2 : inner;
    if (!writes || used + size > inner) [used] = [0, lines.push([])];
    lines.at(-1).push(i);
    used += size;
  });
  const said = on.about ? on.about.split("\n").flatMap((line) => wrap(clean(line), whole - 2)).map((row) => ` ${paint(90, row.trimStart())}`).slice(0, field ? Math.max(0, room - 5) : undefined) : [];
  const size = Math.min(lines.length, DRAWER_ROWS, room - (field ? 4 : 2) - said.length); // without the borders
  if (size < 1 || inner < 10) return field && room > 0 ? [rowOf({ text: field(whole), ...STAYS })] : [];

  const first = Math.max(0, lines.findIndex((line) => line.includes(chosen)) - size + 1);
  const hasChecks = items.some(({ checked }) => checked !== undefined);
  const longest = Math.max(...items.map(({ title }) => title.length)) + (hasChecks ? 4 : 2);
  const hasHelp = items.some(({ help }) => help);
  const column = hasHelp ? Math.min(longest, Math.max(20, Math.floor(inner * 0.6))) : inner;
  /** A border, which says how many there are past it. */
  const border = (from, to, sign, count) => {
    const more = count > 0 ? `─ ${sign} ${count} more ` : "";
    return rowOf({ text: paint(90, `${from}${more}${"─".repeat(Math.max(0, width - 2 - more.length))}${to}`), wheel: on.move, ...STAYS });
  };
  const rows = lines.slice(first, first + size).map((at) => {
    const { title: name, help, header, marks, writes, danger, checked } = items[at[0]];
    const title = hasChecks && !header ? `${checked ? "✓" : " "} ${name}` : name;
    if (writes) {
      const parts = at.map((i) => ({ text: paint(i === chosen ? 7 : 0, ` ${items[i].title} `), run: () => on.pick(i), wheel: on.move, keeps: true }));
      const rest = " ".repeat(Math.max(0, inner + 2 - parts.reduce((all, { text }) => all + Bun.stringWidth(text), 0)));
      return rowOf(paint(90, "│"), ...parts, rest, paint(90, "│"));
    }
    /** With the words that were looked for underlined. */
    const lit = (said) => marked(said, marks).map(([part, isMarked]) => isMarked ? `\x1b[4m${part}\x1b[24m` : part).join("");
    const text = hasHelp ? fit(fit(clean(title), column - 2) + "  " + clean(help ?? ""), inner) : fit(clean(title), inner);
    const inside = at[0] === chosen || header ? paint(header ? 1 : 7, ` ${lit(text)} `) : ` ${danger ? paint(31, lit(text.slice(0, column))) : lit(text.slice(0, column))}${paint(90, lit(text.slice(column)))} `;
    return rowOf({ text: paint(90, "│") + inside + paint(90, "│"), run: () => on.pick(at[0]), wheel: on.move, keeps: true });
  });
  const below = lines.length - first - size;
  return [...said, border("╭", "╮", "↑", first), ...rows, ...(field ? [border("├", "┤", "↓", below), rowOf({ text: `${paint(90, "│")} ${field(inner)} ${paint(90, "│")}`, wheel: on.move, ...STAYS })] : []), border("╰", "╯", "↓", field ? 0 : below)];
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
 * How a chat between two people is, and what they can say of it, in as many rows as it needs.
 * @param {any} telling what createTelling() has in shown()
 * @param {number} width
 * @param {(index: number) => void} pick
 */
export function tellingRows({ says, choices }, width, pick) {
  const rows = [[paint(90, short(clean(says), width))]];
  let used = Bun.stringWidth(textOf(rows[0][0]));
  choices.forEach(({ title, primary }, i) => {
    const size = Bun.stringWidth(title) + 2;
    if (used + size > width) [used] = [0, rows.push([])];
    rows.at(-1).push(...(used ? ["  "] : []), { text: paint(primary ? "4;39" : "4;90", title), run: () => pick(i) });
    used += size;
  });
  return rows.map((parts) => rowOf(...parts));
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
  const spots = []; // where the cursor can be

  function next() {
    rows.push(" ".repeat(indent));
    column = indent;
  }

  for (const { segment } of new Intl.Segmenter().segment(line)) {
    const size = Bun.stringWidth(segment);
    if (column + size > width || (at >= cursor && column >= width)) next();
    if (!place && at >= cursor) place = { row: rows.length - 1, column };
    spots.push({ at, row: rows.length - 1, column });
    if (segment === "\n") next();
    else {
      rows[rows.length - 1] += segment;
      column += size;
    }
    at += segment.length;
  }
  if (!place && column >= width) next();
  spots.push({ at, row: rows.length - 1, column });
  place ??= { row: rows.length - 1, column };
  /** Where the cursor is one row up or down, if there is one. */
  const near = (step) => {
    const row = spots.filter((spot) => spot.row === place.row + step);
    return (row.findLast((spot) => spot.column <= place.column) ?? row[0])?.at;
  };
  return { rows, place, near };
}
