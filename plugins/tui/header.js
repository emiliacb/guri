/** The row over the conversation: where the person is, what it is for, and what shows or hides each side. */
import { headOf, renamesHere } from "guri/ui";
import { filterParts } from "./filters.js";
import { rowOf } from "./hits.js";
import { paint } from "./markdown.js";
import { clean, short } from "./text.js";
import { CALLS } from "./titles.js";

const COLUMN = "◫";
const TOGGLES = { left: "◧", right: "◨" };

/**
 * The name of a view that covers the conversation goes in the place of the one of the channel.
 * @param {any} app
 * @param {number | null} channel
 * @param {number} width
 * @param {{ view?: any, column?: { title: string, isBeside: boolean, isNarrow: boolean, goesBack: boolean, turn: () => void }, filters?: { chosen?: any, run: (id: string) => void }, views: any[], sides: { where: "left" | "right", calls: boolean }[], go: (channel: number) => void, open: (view: string) => void, rename?: () => void, field?: string, search: () => void, menu: () => void, toggle: (where: "left" | "right") => void }} on `column` is the one of the center, `sides` are the ones with something in them, and `field` the one of another name while it is written
 */
export function headerRow(app, channel, width, { view, column, filters, views, sides, go, open, rename, field, search, menu, toggle }) {
  const { parts, goal, asked } = view ? { parts: [{ title: view.title }] } : headOf(app, channel);
  const button = (one) => sides.filter(({ where }) => where === one).map(({ where, calls }) => ({ text: paint(calls ? 35 : 90, ` ${TOGGLES[where]}${calls ? CALLS : ""} `), run: () => toggle(where) }));
  const isShort = width < 60;
  const options = parts.length && !view ? [{ text: paint(90, " … "), run: menu }] : [];
  const start = [...button("left"), ...(column?.isNarrow && column.goesBack ? [{ text: paint(90, " ‹ "), run: column.turn }] : []), ...(column && !column.isNarrow ? [{ text: paint(column.isBeside ? 0 : 90, ` ${COLUMN} `), run: column.turn }] : [])];
  const end = [...(view?.filters ? filterParts(view.filters, isShort, filters) : []), { text: paint(90, isShort ? " ⌕ " : " ⌕ Search "), run: search }, ...button("right")];
  let room = width - [...start, ...options, ...end].map((one) => Bun.stringWidth(one.text ?? one)).reduce((a, b) => a + b, 0);
  const cut = (text, spare = 0) => {
    const shown = room - spare > 1 ? short(clean(text), room - spare) : "";
    room -= Bun.stringWidth(shown);
    return shown;
  };
  const name = app.places().find((one) => one.id === channel)?.name ?? "";
  /** A click on the name of where the person is writes another one in its place. */
  function last(title, i) {
    if (field) {
      const sign = !i && title.startsWith("#") ? "#" : "";
      room -= Bun.stringWidth(sign + field);
      return { text: `${paint(90, sign)}${field}`, keeps: true, run: () => {} };
    }
    return { text: paint(1, cut(title)), ...(!view && rename && renamesHere(name, views) && { run: rename }) };
  }
  const names = parts.flatMap(({ title, id, view: path }, i) => [
    ...(i ? [paint(90, cut("/"))] : []),
    i === parts.length - 1 ? last(title, i) : { text: paint(90, cut(title)), ...((path || id) && { run: () => path ? open(path) : go(id) }) },
  ]);
  const says = [...(goal ? [paint(90, cut(`  ${goal}`, asked ? Bun.stringWidth(asked.title) + 2 : 0))] : []), ...(asked ? [paint(90, cut("  ")), { text: paint("4;90", cut(asked.title)), run: () => go(asked.id) }] : [])];
  return rowOf(...start, ...names, ...options, ...says, " ".repeat(Math.max(0, room)), ...end);
}
