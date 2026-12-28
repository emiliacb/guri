/**
 * The channels that the messages of a conversation opened. The ones that one author opened in a row are one line, below what they said, and the line of more than
 * one opens the list of them in its place. In that list, one that opened others opens them in the same way. The browser loads this file too.
 */
import { isFor, lineOf } from "./jobs.js";
import { plainText } from "./markdown.js";

const NAMED = 2; // how many names the line says

/**
 * What can be pressed: with a `channel` it goes there, and what is `below` one that has it opens apart. `open` is only in what opens something in its place.
 * `waits` says that one waits for the person: itself, or one below that is not seen.
 * @typedef {{ id: string, channel?: number, title: string, rest?: string, text?: string, asks?: boolean, waits: boolean, open?: boolean, depth?: number, label: string }} Opened
 */

/** The channels that each one opened. A thread is not one of them: it is seen in its message. */
function openersOf(places) {
  const byName = new Map(places.map((place) => [place.name, place.id]));
  return Map.groupBy(places.filter(({ source }) => !source), ({ name, progress }) => progress ? progress.from : byName.get(name.slice(0, Math.max(0, name.lastIndexOf("/")))));
}

const titleOf = ({ name }) => name.split("/").at(-1);
const said = (...parts) => parts.filter(Boolean).join(", ");

/** Whether an agent wrote that in the turn that opened those channels: it had read all that it answers before. */
const isOfTurn = ({ type, message }, first) => type === "message" && !message.person && !message.content.system && message.author === first.author && message.read != null && message.read < first.id;

/**
 * What threadOf() gives, with one item of the type "opened" for the channels that an author opened in a row: its `line`, and its `rows` while it is open. It is
 * `under` a message when that is of the same author.
 * @param {any[]} items
 * @param {any[]} places what app.places() gives
 * @param {(id: string) => boolean} isOpen
 * @param {string} [me] who looks
 * @param {number} [now] the time in the gateway
 * @returns {any[]}
 */
export function withOpened(items, places, isOpen, me, now) {
  const isAsking = ({ progress }) => Boolean(progress) && isFor(progress, me);
  const joined = [];
  for (const item of items) {
    const { type, message } = item;
    const last = joined.at(-1);
    const isLine = last?.type === "opened" && !last.isPlaced;
    if (type === "message" && message.content.child) {
      if (isLine && last.message.author === message.author) last.children.push(message.content.child);
      else joined.push({ type: "opened", message, children: [message.content.child] });
    } else if (isLine && isOfTurn(item, last.message)) {
      joined.splice(-1, 1, item, { ...last, isPlaced: true, message: { ...last.message, at: message.at } }); // the text of a turn is saved after what it opened
    } else joined.push(item);
  }
  if (!joined.some(({ type }) => type === "opened")) return joined;

  const openers = openersOf(places);
  const inside = ({ id }, trail) => (openers.get(id) ?? []).filter((one) => !trail.includes(one.id));
  const needs = (place, trail) => isAsking(place) || inside(place, [...trail, place.id]).some((one) => needs(one, [...trail, place.id]));

  function rowsOf(children, above, depth, trail) {
    return children.flatMap((place) => {
      const id = `${above} ${place.id}`;
      const path = [...trail, place.id];
      const below = inside(place, path);
      const open = below.length ? isOpen(id) : undefined;
      const asks = isAsking(place);
      const waits = asks || (!open && below.some((one) => needs(one, path)));
      const title = titleOf(place);
      const text = place.progress ? plainText(lineOf(place.progress, now, place.progress.state === "working" ? "Working now" : undefined)) : "";
      return [{ id, channel: place.id, title, text, asks, waits, open, depth, label: said(text ? `${title}: ${text}` : title, waits && !asks && "one inside waits for you") }, ...(open ? rowsOf(below, id, depth + 1, path) : [])];
    });
  }

  return joined.map((item, i) => {
    if (item.type !== "opened") return item;
    const { message, children } = item;
    const { message: before } = joined[i - 1] ?? {};
    const id = `opened ${message.id}`;
    const trail = [message.channel];
    const alone = children.length === 1;
    const open = alone ? undefined : isOpen(id);
    const title = children.slice(0, NAMED).map(titleOf).join(", ");
    const rest = children.length > NAMED ? `and ${children.length - NAMED} more` : "";
    const waits = !open && children.some((one) => needs(one, trail));
    /** @type {Opened} */
    const line = { id, ...(alone && { channel: children[0].id }), title, rest, waits, open, label: said([title, rest].filter(Boolean).join(" "), waits && "waits for you") };
    return { type: "opened", message, under: Boolean(before && before.author === message.author && !before.content.system), line, rows: open ? rowsOf(children, id, 0, trail) : [] };
  });
}
