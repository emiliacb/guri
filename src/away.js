/**
 * How a person is told of a message that no screen of theirs has seen: through a bridge that they linked from a screen, or in a
 * browser with guri closed, as pushes.js says, and only if they turned it on. The gateway writes the text, which only says who and
 * where: of what a bot writes only the name of a channel can be in it, and nobody but the person chooses where it goes.
 *
 * What is left to tell is computed from the messages, the ones after the last one that was told, so it goes on after the gateway opens again.
 */
import { sayOf } from "./alerts.js";
import { waitOf } from "./bridges.js";
import { Fatal } from "./db.js";
import { endPush, passPush, pushesOf } from "./pushes.js";
import { placeName, placeTitle } from "./rows.js";
import { shownName } from "./who.js";

const UNSEEN_MS = 60_000; // with a screen open, how long a message waits for somebody to see it there
const CLOSED_MS = 10_000; // a screen that closed can be opening again, and so can all of them when the gateway does
const CHECK_MS = 60_000; // the longest timer: one does not count while the computer sleeps
const MAX_PLACES = 3; // channels that one names
const MAX_NAME = 60; // characters of each

const idOf = (person) => `away/${person}`;
const cut = (name) => name.length > MAX_NAME ? `${name.slice(0, MAX_NAME)}…` : name;

/** @param {import("./guri.js").Guri} guri */
export function createAway(guri) {
  const closed = new Map(); // by person, when their last screen did
  const retries = new Map(); // by the id of what tells them, how many times it failed and when to try again
  const sending = new Set(); // the ids of what is telling somebody now
  let opened; // when the gateway did. Before that nothing is sent, so checking new code with a copy of the data tells nobody
  let timer;

  /** It never goes back: the person can turn it off and on while one is being sent. */
  const pass = (person, message) => guri.sql(`UPDATE agents SET told = max(told, ?) WHERE name = ?`, message, person);

  function textOf(person, messages) {
    const places = [...new Set(messages.map(({ path }) => cut(placeTitle(guri, path, person))))];
    if (messages.length === 1) return sayOf({ author: shownName(guri, messages[0].author), notify: messages[0].reason, place: places[0] });
    const more = places.length - MAX_PLACES;
    return `${messages.length} new messages in ${places.slice(0, MAX_PLACES).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
  }

  /**
   * What tells somebody: the bridge that they chose, and each browser where they turned it on. Each one goes on its own.
   * @returns {{ id: string, title: string, person: string, told: number, session?: number, until?: number, send: (text: string, last: import("./guri.js").Message) => Promise<any>, pass: (message: number) => void }[]}
   */
  function waysNow() {
    const { signal } = guri.bridges;
    const bridges = guri.sql("SELECT name AS person, away, told FROM agents WHERE away IS NOT NULL").flatMap(({ person, away, told }) => {
      const { to, until } = guri.bridges.waysOf(person).find(({ bridge }) => bridge === away) ?? {};
      return until === undefined ? [] : { id: idOf(person), title: away, person, told, until, pass: (message) => pass(person, message), send: (text, { id }) => guri.call(`bridge/${away}/send`, { to, text, id: `away-${person}-${id}` }, { signal }) };
    });
    const browsers = pushesOf(guri).filter(({ ui }) => guri.paths.has(`${ui}/ui/tell`)).map(({ id, person, ui, to, told }) => ({
      id: `session/${id}`, title: ui, person, told, session: id, pass: (message) => passPush(guri, to, message),
      async send(title, { id: message, channel, path }) {
        if ((await guri.call(`${ui}/ui/tell`, { to, title, name: placeName(guri, path, person), channel, message }, { signal })).gone) endPush(guri, to);
      },
    }));
    return [...bridges, ...browsers];
  }

  /** @returns {Promise<void>} It never fails, and an error is tried again as the bridges do */
  async function send(way, messages) {
    const { id, title, person } = way;
    const last = messages.at(-1);
    try {
      await way.send(textOf(person, messages), last);
      way.pass(last.id);
      retries.delete(id);
    } catch (error) {
      const { tries = 0 } = retries.get(id) ?? {};
      const wait = waitOf(tries, error);
      if (wait) retries.set(id, { tries: tries + 1, at: Date.now() + wait });
      else way.pass(last.id);
      console.error(`${title} could not tell ${person} of what is new${wait ? `, trying again in ${wait / 1_000} s` : ""}: ${error.message}`);
    }
  }

  /** Tells a person what is due. @returns {number} when to look again, or Infinity if only something new can change it */
  function attendOne(way) {
    const { id, person, told, session, until = Infinity } = way;
    const now = Date.now();
    if (sending.has(id) || !guri.agent(person).password) return Infinity;
    const { at: again = 0 } = retries.get(id) ?? {};
    if (again > now) return again;
    if (until < now) return Infinity; // the service takes nothing until they write there

    const left = guri.find("m.id > ? AND m.content ->> '$.text' <> ''", told)
      .flatMap((one) => one.id > guri.attention.lastSeen(person, one.channel) ? { ...one, reason: guri.attention.reasonFor(person, one) } : []).filter(({ reason }) => reason);
    if (!left.length) way.pass(guri.lastId()); // so they are not read again
    const screens = guri.screens(person);
    // The page of that same browser says what it showed. A phone stops it and it still seems open, so it is only given the time to say it.
    const isElsewhere = screens.some((one) => session === undefined || one.session !== session);
    const dueAt = ({ at }) => isElsewhere ? at + UNSEEN_MS : Math.max(at + (screens.length ? CLOSED_MS : 0), (closed.get(person) ?? opened) + CLOSED_MS);
    const due = left.filter((one) => dueAt(one) <= now);
    if (!due.length) return left.length ? dueAt(left[0]) : Infinity;
    sending.add(id);
    guri.jobs.set(id, send(way, due).finally(() => { sending.delete(id); soon(); }));
    return Infinity;
  }

  function attend() {
    if (guri.stopped) return;
    const at = Math.min(...waysNow().map(attendOne));
    if (at < Infinity) wait(Math.min(Math.max(at - Date.now(), 0), CHECK_MS));
  }

  function wait(ms) {
    clearTimeout(timer);
    timer = setTimeout(attend, ms);
  }
  /** Something changed. What comes together is told in one. */
  function soon() { if (opened) wait(0); }

  return {
    soon,
    attend,
    /** Only the gateway does it, after the bridges. */
    open() {
      opened = Date.now();
      soon();
    },
    /** The last screen of a person closed. */
    left(person) {
      closed.set(person, Date.now());
      soon();
    },
    /** The bridge that tells a person, if they turned it on. */
    of: (person) => guri.sql("SELECT away FROM agents WHERE name = ?", person)[0]?.away ?? undefined,
    /** @param {string} [bridge] one where the person has linked their account, or nothing to turn it off. It starts from now */
    set(person, bridge) {
      const names = guri.bridges.waysOf(person).map((one) => one.bridge);
      if (bridge && !names.includes(bridge)) throw new Fatal(`it can be ${names.join(", ") || "nothing yet"}: only a service that you linked in the settings and where you have written since`);
      guri.sql("UPDATE agents SET away = ?, told = ? WHERE name = ?", bridge ?? null, guri.lastId(), person);
      retries.delete(idOf(person));
      guri.onChange();
      guri.onSettings();
    },
  };
}
