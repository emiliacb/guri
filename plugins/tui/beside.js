/** The data of the row of a view that is open, next to its conversation. */
import { hitsOf, rowOf, textOf } from "./hits.js";
import { lineRow } from "./line.js";
import { paint, wrap } from "./markdown.js";
import { clean, fit } from "./text.js";

const NAMES = 9; // columns of the name of a fact
const SPLIT = 72; // columns from which the data of an open row is beside its conversation
const BESIDE = 32;

const capital = (word) => word[0].toUpperCase() + word.slice(1);

/**
 * Where the data goes: beside the conversation, which takes what is left, or over it where there is no room.
 * @param {any} center createCenter() of the navigation
 */
export function placeBeside(center, { left, width, line, redraw }) {
  const open = center.beside();
  const isBeside = Boolean(open) && width >= SPLIT;
  const asked = center.naming();
  const about = open ? besideRows(open, isBeside ? BESIDE - 1 : width, {
    chosen: center.chosen() === "beside", line, asked: asked?.fields ? asked : undefined,
    run: (key) => { center.run("beside", key); redraw(); }, leave: () => { center.back(); redraw(); },
  }) : [];
  return {
    left: isBeside ? left + BESIDE : left,
    width: isBeside ? width - BESIDE : width,
    /** The rows that go over the conversation, `most` at most. */
    over: (most) => isBeside ? [] : about.slice(0, Math.max(0, most)),
    /** @param {number} height the rows of the screen @returns the column next to the conversation and what a click does there, or nothing */
    column(height) {
      if (!isBeside) return;
      const rows = Array.from({ length: height }, (_, i) => about[i] ?? "");
      return { side: { column: left + 1, width: BESIDE, rows: rows.map((row) => `${fit(textOf(row), BESIDE - 1)}${paint(90, "│")}`) }, hits: hitsOf(rows, 0, left) };
    },
  };
}

/** @param {any} open what createCenter() has in beside() @param {{ chosen: boolean, run: (key: string) => void, leave: () => void, asked?: { hint: string }, line: any }} on `asked` is the small field while it asks for a field of an action, and `line` what is written there */
function besideRows({ about, groups, actions }, width, { chosen, run, leave, asked, line }) {
  const room = width - 2;
  const acts = [[]];
  for (const { title, key } of actions) {
    const one = { text: paint(chosen ? 7 : 4, capital(title)), run: () => run(key) };
    const used = acts.at(-1).reduce((sum, { title: other }) => sum + other.length + 2, 0);
    if (used && used + title.length > room) acts.push([]);
    acts.at(-1).push({ ...one, title });
  }
  return [
    rowOf(" ", { text: paint(4, "‹ Back"), run: leave }), "",
    ...wrap(clean(about), room).slice(0, 4).map((row) => ` ${paint(1, row)}`), "",
    ...acts.map((row) => rowOf(" ", ...row.flatMap((one, i) => [...(i ? ["  "] : []), one]))),
    ...(asked ? ["", paint(36, ` ${asked.hint}`), ` ${lineRow(line, room, "")}`] : []),
    ...groups.flatMap(({ title, facts, empty }) => ["", ...(title ? [paint(36, ` ${title}`)] : []),
      ...(facts.length ? facts : [["", empty]]).flatMap(([name, value]) => {
        const size = title || !name ? Math.min(17, Bun.stringWidth(name) + 2) : NAMES;
        return wrap(clean(value), Math.max(1, room - size)).map((row, i) => ` ${paint(90, fit(i ? "" : clean(name), size))}${row}`);
      })]),
  ];
}
