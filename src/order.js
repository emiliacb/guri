/**
 * Whose turn is next when not all can work at once. The order is not saved: it comes from the messages, so it is the same when guri opens again.
 *
 * The person with the fewest turns at work goes first, and then the one that has waited longest since their last answer. Of one person, what
 * they just wrote goes first, the newest before, and then the rest, what an agent or a routine asked, the oldest before.
 */
import { askedIn, wroteIn } from "./turns.js";

const REST_MS = 10 * 60_000; // how much later what no person just wrote counts

/**
 * A turn that waits or works. `root` is what started it all, `wrote` the last message that the person just wrote in it, and `since` when it began to wait. A command is `free`: it asks no model, so it waits for nobody. `began` is when it began to work.
 * @typedef {{ key: string, bot: string, channel: number, person: string, root: string | number, wrote?: number, at: number, since: number, host: string, free: boolean, began?: number }} Turn
 */

const byWhatTheyWrote = (a, b) => (b.wrote ?? 0) - (a.wrote ?? 0) || a.at - b.at;

/** Takes one from each group in turns. What each group has at work counts as already taken. @param {Turn[]} turns already in the order of their group */
function inTurns(turns, working, groupOf, compare) {
  const taken = new Map();
  const next = (turn) => taken.set(groupOf(turn), (taken.get(groupOf(turn)) ?? 0) + 1).get(groupOf(turn));
  working.forEach(next);
  return turns.map((turn) => ({ turn, place: next(turn) })).sort((a, b) => a.place - b.place || compare(a.turn, b.turn)).map(({ turn }) => turn);
}

/**
 * @param {Turn[]} waiting
 * @param {Turn[]} working
 * @returns {Turn[]} the ones that wait, the next one first
 */
export function inOrder(waiting, working = []) {
  const own = inTurns(waiting.toSorted(byWhatTheyWrote), working, ({ root }) => root, byWhatTheyWrote);
  return inTurns(own, working, ({ person }) => person, (a, b) => a.since - b.since);
}

/** @param {import("./guri.js").Guri} guri */
export function createOrder(guri) {
  const roots = new WeakMap(); // by message

  /** The message of a person that led to another one. All the routines of a person are one. */
  function rootOf(message, person) {
    if (!roots.has(message)) {
      const first = message.person ? message : [...guri.attention.causesOf(message)].at(-1) ?? message;
      roots.set(message, first.person && first.content.asked !== undefined ? `routines of ${person}` : first.id);
    }
    return roots.get(message);
  }

  /** When the last answer to each person ended. */
  function ends() {
    const last = new Map();
    for (const { past } of guri.states.values()) {
      const turn = past.at(-1) ?? [];
      const person = askedIn(turn)?.starter;
      if (person) last.set(person, Math.max(last.get(person) ?? 0, turn.at(-1).at));
    }
    return last;
  }

  /** What each bot has to do and does not do yet. @param {(key: string) => boolean} isWorking by the key of its state @returns {Turn[]} */
  function waiting(isWorking) {
    const ended = ends();
    const turns = [];
    for (const [key, state] of guri.states) {
      const work = isWorking(key) ? undefined : guri.chats.next(state);
      if (work) turns.push(turnOf(key, state, work, ended));
    }
    return turns;
  }

  /** @returns {Turn} */
  function turnOf(key, { bot, channel }, { rows, type }, ended) {
    const asked = askedIn(rows);
    const person = asked.starter ?? asked.author;
    const wrote = wroteIn(rows)?.id;
    const at = guri.chats.startOf(asked);
    return { key, bot, channel, person, root: rootOf(asked, person), wrote, at, since: Math.max(wrote ? at : at + REST_MS, ended.get(person) ?? 0), host: asked.host, free: type === "command" };
  }

  return { waiting };
}
