/** The chats, where somebody asked for them: one says how it is, and more than one how many are done, with each one inside. */
import { isMet, lineOf, plainText } from "guri/ui";
import { CORNER, avatar, col, icon, row, text } from "./elements.js";

const HIGH = 34;

export const nameOf = ({ name }) => name.split("/").at(-1);

/** One chat: whose it is, and what it needs or does. */
function chatRow(app, { id, progress, ...place }, isPicked) {
  const says = plainText(lineOf(progress, progress.state === "working" ? "Working now" : undefined));
  return row({ key: `chat ${id}`, h: HIGH, px: 8, gap: 9, radius: CORNER.medium, wide: true, hover: "hover", role: "button", label: `${nameOf(place)}: ${says}`, do: ["go", id], ...(isPicked && { ring: true }) },
    avatar(app, progress.agent, 18), text(nameOf(place), { weight: 500, cut: true, maxw: 232 }),
    row({ grow: 1, basis: 0, shrink: true, end: true }, text(says, { size: 13, cut: true, shrink: true, color: progress.state === "needs" ? "accent" : "quiet" })));
}

/** One line for each chat. They are 8 px at the left, so what is in them starts where the text does. */
export const linesOf = (app, places, picked) => col({ wide: true, maxw: 472, h: places.length * HIGH }, col({ pin: [0, 0, null, -8] }, places.map((place) => chatRow(app, place, place.id === picked))));

/**
 * @param {any} app
 * @param {any[]} places the ones of the chats, as app.places() gives them
 * @param {{ key: string, open: boolean, picked?: number }} how whether each one is seen, and the channel that the arrows are on
 */
export function chatsNode(app, places, { key, open, picked }) {
  const done = places.filter(({ progress }) => isMet(progress)).length;
  const says = done === places.length ? "All done" : `${done} of ${places.length} done`;
  const isOpen = open || places.some(({ id }) => id === picked);
  return col({ key, wide: true, maxw: 472, ...(places.length > 1 ? { gap: 8 } : { pt: 4 }) },
    places.length > 1 && row({}, row({ key: `${key} fold`, gap: 5, group: true, role: "button", label: says, expanded: isOpen, do: ["fold", key] }, text(says, { color: "quiet", lit: "text" }), icon("chevron-right", { size: 13, lit: "text", turn: isOpen ? 90 : 0 }))),
    (isOpen || places.length === 1) && linesOf(app, places, picked));
}
