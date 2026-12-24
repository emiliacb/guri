/** The row over the conversation: where the person is, what it is for, and what shows or hides each side. */
import { headOf } from "guri/ui";
import { rowOf } from "./hits.js";
import { paint } from "./markdown.js";
import { clean, short } from "./text.js";

const TOGGLES = { left: "◧", right: "◨" };

/**
 * @param {any[]} places
 * @param {number | null} channel
 * @param {number} width
 * @param {{ sides: { where: "left" | "right", news: boolean }[], go: (channel: number) => void, seek: () => void, menu: () => void, toggle: (where: "left" | "right") => void }} on `sides` are the ones with something in them
 */
export function headerRow(places, channel, width, { sides, go, seek, menu, toggle }) {
  const { parts, goal, asked } = headOf(places, channel);
  const button = (one) => sides.filter(({ where }) => where === one).map(({ where, news }) => ({ text: paint(news ? 39 : 90, ` ${TOGGLES[where]}${news ? "●" : ""} `), run: () => toggle(where) }));
  const end = [...(parts.length ? [{ text: paint(90, " … "), run: menu }] : []), ...button("right")];
  let room = width - [...button("left"), ...end].map(({ text }) => Bun.stringWidth(text)).reduce((a, b) => a + b, 0);
  const cut = (text) => {
    const shown = room > 1 ? short(clean(text), room) : "";
    room -= Bun.stringWidth(shown);
    return shown;
  };
  const names = parts.flatMap(({ title, id }, i) => [
    ...(i ? [paint(90, cut("/"))] : []),
    i === parts.length - 1 ? { text: paint(1, cut(title)), run: seek } : { text: paint(90, cut(title)), ...(id && { run: () => go(id) }) },
  ]);
  const says = [...(goal ? [paint(90, cut(`  ${goal}`))] : []), ...(asked ? [paint(90, cut("  ")), { text: paint("4;90", cut(asked.title)), run: () => go(asked.id) }] : [])];
  return rowOf(...button("left"), ...names, ...says, " ".repeat(Math.max(0, room)), ...end);
}
