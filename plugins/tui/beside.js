/** The data of the row of a view that is open, over its conversation. */
import { monthOf, pickedIn, stepped } from "guri/ui";
import { calendarRows } from "./filters.js";
import { rowOf, textOf, under } from "./hits.js";
import { areaRows, lineRow, moveIn } from "./line.js";
import { paint, wrap } from "./markdown.js";
import { clean } from "./text.js";

const GAP = "  "; // between the data of a row
const AREA = 6; // rows of a long field
const MONTH = 12; // the least rows where a month is seen with its field
const WHEEL_ROWS = 3;

/** @type {WeakMap<object, { of: string, top: number, most: number, room: number }>} where the data of each center is scrolled to */
const scrolls = new WeakMap();

/** The page keys move the data while the keys are on it. @returns {boolean} whether they did */
export function scrollBeside(center, rows) {
  const at = scrolls.get(center);
  if (!at?.most || !center.beside() || !["beside", "whole"].includes(center.chosen())) return false;
  at.top = Math.max(0, Math.min(at.most, at.top - rows));
  return true;
}

/** Up or down in a long field that is being written. */
export const moveField = (center, line, step) => moveIn(line, step, scrolls.get(center).room - 1);

/** The rows that fit, from where it is scrolled to, with the wheel and what is being written in sight. */
function inSight(at, { rows, field }, height, width) {
  at.most = Math.max(0, rows.length - height);
  if (field) at.top = Math.min(field[0] - 1, Math.max(at.top, field[1] + 2 - height));
  at.top = Math.max(0, Math.min(at.most, at.top));
  if (!at.most) return rows;
  const wheel = (step) => { at.top += step * WHEEL_ROWS; };
  const more = [at.top > 0 && "↑ more", at.top < at.most && "↓ more"];
  return rows.slice(at.top, at.top + height).map((row, i, all) => {
    const said = height > 3 && ((i === 0 && more[0]) || (i === all.length - 1 && more[1]));
    const shown = said ? rowOf(" ", { text: paint(90, said), run: () => wheel(i ? 1 : -1) }) : row;
    return { text: textOf(shown), hits: [{ from: 0, to: width, wheel }, ...(typeof shown === "string" ? [] : shown.hits)] };
  });
}

const capital = (word) => word[0].toUpperCase() + word.slice(1);

/** Some parts one after the other, in as many rows as they need. */
function flowed(parts, width) {
  const rows = [];
  let left = 0;
  for (const part of parts) {
    const size = Bun.stringWidth(textOf(part)) + GAP.length;
    if (size - GAP.length > left) {
      rows.push([]);
      left = width;
    } else rows.at(-1).push(GAP);
    rows.at(-1).push(part);
    left -= size;
  }
  return rows;
}

/**
 * @param {any} center createCenter() of the navigation
 * @param {number} most how many rows there are for it
 * @param {{ width: number, line: any, redraw: () => void, write: (text: string) => void }} on `write` puts another text in the small field
 * @returns {import("./hits.js").Row[]}
 */
export function dataRows(center, most, { width, line, redraw, write }) {
  const open = center.beside();
  if (!open || most <= 0) return [];
  const of = `${open.path} ${open.channel} ${open.title}`;
  if (scrolls.get(center)?.of !== of) scrolls.set(center, { of, top: 0, most: 0, room: 0 });
  const at = scrolls.get(center);
  at.room = width - 2;
  const asked = center.naming();
  return inSight(at, besideRows(open, width, {
    chosen: center.chosen(), line, height: most, write, redraw, asked: asked?.fields ? asked : undefined,
    run: (id, key) => { center.run(id, key); redraw(); },
  }), most, width);
}

/** @type {WeakMap<object, string>} the month that is seen for each written line, when it is not its own */
const months = new WeakMap();

/** The month of the time that is written, where a click chooses another day. */
function monthRows(line, width, write, redraw) {
  const [day, time] = pickedIn(line.text);
  const shown = months.get(line) ?? day;
  const turn = (by) => months.set(line, stepped(`${shown.slice(0, 8)}01`, "Month", by).slice(0, 10));
  const rows = calendarRows({ ...monthOf(shown, { from: day }), at: day, pick: (one) => write(`${one} ${time}`), turn }, redraw);
  return ["", ...rows].map((row) => under(row, width, { keeps: true, run() {} })); // a click between the days would leave the field
}

/**
 * @param {any} open what createCenter() has in beside()
 * @param {{ chosen: any, run: (id: string, key?: string) => void, asked?: { hint: string, long?: boolean, time?: boolean }, line: any, height: number, write: (text: string) => void, redraw: () => void }} on `asked` is the small field while it asks for a field of an action, and `line` what is written there
 * @returns the rows, and in `field` the first and the last one of what is being written
 */
function besideRows({ about, groups, actions, hides }, width, { chosen, run, asked, line, height, write, redraw }) {
  const room = width - 2;
  const rows = (parts) => flowed(parts, room).map((row) => rowOf(" ", ...row));
  const top = [
    ...wrap(clean(about), room).slice(0, 2).map((row) => ` ${paint(1, row)}`),
    ...rows(actions.map(({ title, key }) => ({ text: paint(chosen === "beside" ? 7 : 4, capital(title)), run: () => run("beside", key) }))),
  ];
  const written = !asked ? [] : asked.long ? areaRows(line, room, Math.max(1, Math.min(AREA, height - 4))) : [lineRow(line, room, "")];
  const month = asked?.time ? monthRows(line, width, write, redraw) : [];
  const field = asked && [top.length + 1, top.length + 1 + written.length + (height > MONTH ? month.length : 0)];
  if (asked) top.push("", paint(36, ` ${asked.hint}`), ...written.map((row) => ` ${row}`), ...month);
  return { field, rows: [
    ...top,
    ...groups.flatMap(({ title, facts, empty }) => rows([
      ...(title ? [paint(36, title)] : []), ...(facts.length ? facts.map(([name, value]) => `${paint(90, clean(name))} ${clean(value)}`) : [paint(90, empty)]),
    ])),
    ...(hides ? rows([paint(90, "Not all of this channel is shown."), { text: paint(chosen === "whole" ? 7 : 4, "Show the whole channel"), run: () => run("whole") }]) : []),
    paint(90, "─".repeat(width)),
  ] };
}
