/** The row over the conversation: where the person is, what it is for, and what shows or hides each side. */
import { headOf } from "guri/ui";
import { rowOf } from "./hits.js";
import { paint } from "./markdown.js";
import { clean, short } from "./text.js";

const TOGGLES = { left: "◧", right: "◨" };

/**
 * The name of a view that covers the conversation goes in the place of the one of the channel, with a tab for each agent if it has them.
 * @param {any[]} places
 * @param {number | null} channel
 * @param {number} width
 * @param {{ view?: any, page?: "page" | "messages", chosen?: any, turn: () => void, choose: (agent?: string) => void, sides: { where: "left" | "right", news: boolean }[], go: (channel: number) => void, seek: () => void, menu: () => void, toggle: (where: "left" | "right") => void }} on `sides` are the ones with something in them, `page` which side of a page is there, and `chosen` what the keys chose in the center
 */
export function headerRow(places, channel, width, { view, page, chosen, sides, go, seek, menu, toggle, turn, choose }) {
  const { parts, goal, asked } = view ? { parts: [{ title: view.title }] } : headOf(places, channel);
  const button = (one) => sides.filter(({ where }) => where === one).map(({ where, news }) => ({ text: paint(news ? 39 : 90, ` ${TOGGLES[where]}${news ? "●" : ""} `), run: () => toggle(where) }));
  const turns = page ? ["page", "messages"].flatMap((one) => [{ text: paint(one === page ? 1 : chosen === "turn" ? 7 : "4;90", one[0].toUpperCase() + one.slice(1)), ...(one !== page && { run: turn }) }, " "]) : [];
  const end = [...turns, ...(parts.length && !view ? [{ text: paint(90, " … "), run: menu }] : []), ...button("right")];
  let room = width - [...button("left"), ...end].map((one) => Bun.stringWidth(one.text ?? one)).reduce((a, b) => a + b, 0);
  const cut = (text, spare = 0) => {
    const shown = room - spare > 1 ? short(clean(text), room - spare) : "";
    room -= Bun.stringWidth(shown);
    return shown;
  };
  const names = parts.flatMap(({ title, id }, i) => [
    ...(i ? [paint(90, cut("/"))] : []),
    i === parts.length - 1 ? { text: paint(1, cut(title)), ...(!view && { run: seek }) } : { text: paint(90, cut(title)), ...(id && { run: () => go(id) }) },
  ]);
  const says = [...(goal ? [paint(90, cut(`  ${goal}`, asked ? Bun.stringWidth(asked.title) + 2 : 0))] : []), ...(asked ? [paint(90, cut("  ")), { text: paint("4;90", cut(asked.title)), run: () => go(asked.id) }] : [])];
  const tabs = (view?.tabs ?? []).flatMap(({ title, path, current, news }) => [paint(90, cut("  ")), { text: paint(!current ? "4;90" : chosen === "tabs" ? 7 : 1, cut(`${title}${news ? " ●" : ""}`)), run: () => choose(path) }]);
  return rowOf(...button("left"), ...names, ...tabs, ...says, " ".repeat(Math.max(0, room)), ...end);
}
