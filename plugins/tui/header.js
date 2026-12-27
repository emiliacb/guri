/** The row over the conversation: where the person is, what it is for, and what shows or hides each side. */
import { headOf, renamesHere } from "guri/ui";
import { rowOf } from "./hits.js";
import { paint } from "./markdown.js";
import { clean, short } from "./text.js";

const TOGGLES = { left: "◧", right: "◨" };

/**
 * The name of a view that covers the conversation goes in the place of the one of the channel, with a tab for each agent if it has them.
 * @param {any[]} places
 * @param {number | null} channel
 * @param {number} width
 * @param {{ view?: any, views: any[], chosen?: any, choose: (agent?: string) => void, sides: { where: "left" | "right", news: boolean }[], go: (channel: number) => void, rename: () => void, field?: string, search: () => void, menu: () => void, toggle: (where: "left" | "right") => void }} on `sides` are the ones with something in them, `chosen` what the keys chose in the center, and `field` the one of another name while it is written
 */
export function headerRow(places, channel, width, { view, views, chosen, sides, go, rename, field, search, menu, toggle, choose }) {
  const { parts, goal, asked } = view ? { parts: [{ title: view.title }] } : headOf(places, channel, views);
  const button = (one) => sides.filter(({ where }) => where === one).map(({ where, news }) => ({ text: paint(news ? 39 : 90, ` ${TOGGLES[where]}${news ? "●" : ""} `), run: () => toggle(where) }));
  const options = parts.length && !view ? [{ text: paint(90, " … "), run: menu }] : [];
  const end = [{ text: paint(90, width < 60 ? " ⌕ " : " ⌕ Search "), run: search }, ...button("right")];
  let room = width - [...button("left"), ...options, ...end].map((one) => Bun.stringWidth(one.text ?? one)).reduce((a, b) => a + b, 0);
  const cut = (text, spare = 0) => {
    const shown = room - spare > 1 ? short(clean(text), room - spare) : "";
    room -= Bun.stringWidth(shown);
    return shown;
  };
  const name = places.find((one) => one.id === channel)?.name ?? "";
  /** A click on the name of where the person is writes another one in its place. */
  function last(title, i) {
    if (field) {
      const sign = !i && title.startsWith("#") ? "#" : "";
      room -= Bun.stringWidth(sign + field);
      return { text: `${paint(90, sign)}${field}`, keeps: true, run: () => {} };
    }
    return { text: paint(1, cut(title)), ...(!view && renamesHere(name, views) && { run: rename }) };
  }
  const names = parts.flatMap(({ title, id }, i) => [
    ...(i ? [paint(90, cut("/"))] : []),
    i === parts.length - 1 ? last(title, i) : { text: paint(90, cut(title)), ...(id && { run: () => go(id) }) },
  ]);
  const says = [...(goal ? [paint(90, cut(`  ${goal}`, asked ? Bun.stringWidth(asked.title) + 2 : 0))] : []), ...(asked ? [paint(90, cut("  ")), { text: paint("4;90", cut(asked.title)), run: () => go(asked.id) }] : [])];
  const tabs = (view?.tabs ?? []).flatMap(({ title, path, current, news }) => [paint(90, cut("  ")), { text: paint(!current ? "4;90" : chosen === "tabs" ? 7 : 1, cut(`${title}${news ? " ●" : ""}`)), run: () => choose(path) }]);
  return rowOf(...button("left"), ...names, ...options, ...tabs, ...says, " ".repeat(Math.max(0, room)), ...end);
}
