/** The filters of a board: the buttons over it, and what the column beside them has. What there is to choose is in createCenter(). */
import { WEEK } from "guri/ui";
import { COLUMN } from "./column.js";
import { rowOf } from "./hits.js";
import { paint, wrap } from "./markdown.js";
import { face } from "./sidebar.js";
import { clean, fit, short } from "./text.js";

const ROOM = COLUMN - 4; // of what is in it, between its line and its sides
const MARKS = { many: ["☐", "▣"], one: ["○", "◉"] };

/** How many cards are seen, what clears the filters and what opens the column, as parts of the header. */
export function filterParts({ open, on, all, seen }, isShort, { chosen, run }) {
  return [
    ...(on ? [...(isShort ? [] : [paint(90, `${seen} of ${all} `)]), { text: paint(chosen === "clear" ? 7 : 90, " Clear "), run: () => run("clear") }] : []),
    { text: paint(chosen === "filters" ? 7 : open || on ? 1 : 90, ` ≡${isShort ? "" : " Filters"}${on ? ` ${on}` : ""} `), run: () => run("filters") },
  ];
}

/** A month, whose days and arrows are clicked. */
export function calendarRows({ title, weeks, at, pick, turn }, then) {
  const does = (run) => ({ keeps: true, run() { run(); then(); } }); // over a field that is open, which stays
  const dayPart = ({ day, n, out, today, edge, inside }) => ({ text: paint([day === at || edge ? 7 : out ? 90 : 39, ...(day === at ? [1, 4] : today ? [4] : []), ...(inside && !edge ? [36] : [])].join(";"), String(n).padStart(2)), ...does(() => pick(day)) });
  return [
    rowOf("   ", paint(1, fit(title, ROOM - 8)), { text: " ‹ ", ...does(() => turn(-1)) }, { text: " › ", ...does(() => turn(1)) }),
    paint(90, `   ${WEEK.map((day) => day.slice(0, 2)).join(" ")}`),
    ...weeks.map((days) => rowOf("   ", ...days.flatMap((one, i) => [...(i ? [" "] : []), dayPart(one)]))),
  ];
}

function choiceLine({ id, title, text, agent, count, checked, calendar }, many, { chosen, run, colorOf, redraw }) {
  const [mark, end] = [MARKS[many ? "many" : "one"][Number(checked)], count === undefined ? "" : ` ${count}`];
  const room = ROOM - 2 - end.length - (agent ? 4 : 0);
  const does = { run: () => run(id) };
  return { index: id, rows: [
    rowOf(" ", { text: `${paint(checked ? 36 : 90, mark)} ${agent ? `${face(agent, colorOf(agent))} ` : ""}${paint(id === chosen ? 7 : checked ? 1 : 39, fit(clean(title), room))}${paint(90, end)}`, ...does }),
    ...(text ? [rowOf({ text: paint(90, `   ${short(clean(text), ROOM - 2)}`), ...does })] : []),
    ...(calendar ? calendarRows(calendar, redraw) : []),
  ] };
}

/** @returns {import("./center.js").Line[]} */
export const panelLines = ({ groups }, on) => groups.flatMap(({ title, many, rows }) => [
  ...(title ? [{ rows: [paint(90, ` ${title}`)] }] : []),
  ...rows.map((one) => choiceLine(one, many, on)),
  { rows: [""] },
]);

/** What is said when no card fits, with what clears the filters. */
export const emptyLines = (note, width, { chosen, run }) => [{ index: "clear", rows: [...wrap(clean(note), width - 1).map((row) => paint(90, ` ${row}`)), "", rowOf(" ", { text: paint(chosen === "clear" ? 7 : 4, "Clear"), run: () => run("clear") })] }];
