/** The subchannels that the messages opened, below them: which one the arrows chose, and which ones show what they have. The browser loads this file too. */
import { withOpened } from "./opened.js";
import { byId } from "./view.js";

/** @param {{ app: any, field: { text: () => string }, cards: () => import("./opened.js").Opened[], go: (channel: number) => void }} options as in createNavigation() */
export function createUnfolding({ app, field, cards, go }) {
  let picked; // the id of what withOpened() gives, selected with the arrows
  const unfolded = new Set(); // the ones of withOpened() that show what they opened

  function turn(id) {
    if (!unfolded.delete(id)) unfolded.add(id);
    else if (String(picked).startsWith(`${id} `)) picked = id;
  }

  function enter({ id, channel }) {
    if (channel === undefined) turn(id);
    else go(channel);
  }

  /** Right opens the chosen one in its place, and Left closes it. */
  function turnPicked(key) {
    const one = app.state.channel === null || field.text() ? undefined : byId(cards(), picked);
    if (one?.open !== { left: true, right: false }[key]) return false;
    turn(one.id);
    return true;
  }

  /** What a key does with the subchannels on the screen. Up selects one when nothing is typed. False if it is for the text. */
  function press(key) {
    if (app.state.channel === null) return false;
    const shown = cards();
    const at = shown.findIndex(({ id }) => id === picked);
    if (at < 0 && (key !== "up" || field.text() || !shown.length)) return false;
    if (key === "enter" && shown[at].channel === undefined) return turnPicked(shown[at].open ? "left" : "right");
    picked = { up: at < 0 ? shown.at(-1) : shown[Math.max(0, at - 1)], down: shown[at + 1] }[key]?.id;
    if (key === "enter") enter(shown[at]);
    return ["up", "down", "enter"].includes(key);
  }

  return {
    turn, enter, turnPicked, press,
    picked: () => picked,
    rest() { picked = undefined; },
    /** What withOpened() says of what threadOf() gives. */
    within: (items) => withOpened(items, app.places(), (id) => unfolded.has(id), app.me()?.name, app.now()),
  };
}
