/**
 * How a person is told of a message that no screen of theirs has seen: through a bridge that they linked from a screen, and only if
 * they turned it on. The gateway writes the text, which only says who and where: of what a bot writes only the name of a channel can be in it, and nobody
 * but the person chooses where it goes.
 *
 * What is left to tell is computed from the messages, the ones after the last one that was told, so it goes on after the gateway opens again.
 */
import { sayOf } from "./alerts.js";
import { waitOf } from "./bridges.js";
import { Fatal } from "./db.js";
import { placeTitle } from "./rows.js";

const UNSEEN_MS = 60_000; // with a screen open, how long a message waits for somebody to see it there
const CLOSED_MS = 10_000; // a screen that closed can be opening again, and so can all of them when the gateway does
const CHECK_MS = 60_000; // the longest timer: one does not count while the computer sleeps
const HOUR_MS = 3_600_000;
const MAX_HOUR = 10; // for each person. What is over it waits and goes as one
const MAX_PLACES = 3; // channels that one names
const MAX_NAME = 60; // characters of each

const cut = (name) => name.length > MAX_NAME ? `${name.slice(0, MAX_NAME)}…` : name;

/** @param {import("./guri.js").Guri} guri */
export function createAway(guri) {
  const closed = new Map(); // by person, when their last screen did
  const retries = new Map(); // by person, how many times it failed and when to try again
  const sending = new Set(); // the people who are being told
  let opened; // when the gateway did. Before that nothing is sent, so checking new code with a copy of the data tells nobody
  let timer;

  const rowOf = (person) => guri.sql("SELECT w.bridge, w.message, w.times FROM away w JOIN agents a ON a.id = w.agent WHERE a.name = ?", person)[0];
  const ofPerson = "WHERE agent = (SELECT id FROM agents WHERE name = ?)";
  /** It never goes back: the person can turn it off and on while one is being sent. */
  const pass = (person, message) => guri.sql(`UPDATE away SET message = max(message, ?) ${ofPerson}`, message, person);

  function textOf(person, messages) {
    const places = [...new Set(messages.map(({ path }) => cut(placeTitle(guri, path, person))))];
    if (messages.length === 1) return sayOf({ author: messages[0].author, notify: messages[0].reason, place: places[0] });
    const more = places.length - MAX_PLACES;
    return `${messages.length} new messages in ${places.slice(0, MAX_PLACES).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
  }

  /** @returns {Promise<void>} It never fails, and an error is tried again as the bridges do */
  async function send(person, { bridge, to }, messages, times) {
    const last = messages.at(-1).id;
    const done = () => pass(person, last);
    try {
      await guri.call(`bridge/${bridge}/send`, { to, text: textOf(person, messages), id: `away-${person}-${last}` }, { signal: guri.bridges.signal });
      done();
      guri.sql(`UPDATE away SET times = ? ${ofPerson}`, JSON.stringify([...times, Date.now()]), person);
      retries.delete(person);
    } catch (error) {
      const { tries = 0 } = retries.get(person) ?? {};
      const wait = error instanceof Fatal ? undefined : waitOf(tries);
      if (wait) retries.set(person, { tries: tries + 1, at: Date.now() + wait });
      else done();
      console.error(`${bridge} could not tell ${person} of what is new${wait ? `, trying again in ${wait / 1_000} s` : ""}: ${error.message}`);
    }
  }

  /** Tells a person what is due. @returns {number} when to look again, or Infinity if only something new can change it */
  function attendOne(person, { bridge, message, times }) {
    const now = Date.now();
    const way = guri.bridges.waysOf(person).find((one) => one.bridge === bridge);
    if (!way || sending.has(person) || !guri.agent(person).password) return Infinity;
    const recent = JSON.parse(times).filter((at) => at > now - HOUR_MS);
    const { at: again = 0 } = retries.get(person) ?? {};
    if (recent.length >= MAX_HOUR) return recent[0] + HOUR_MS;
    if (again > now) return again;
    if (way.until < now) return Infinity; // the service takes nothing until they write there

    const left = guri.find("m.id > ? AND m.content ->> '$.text' <> ''", message)
      .flatMap((one) => one.id > guri.attention.lastSeen(person, one.channel) ? { ...one, reason: guri.attention.reasonFor(person, one) } : []).filter(({ reason }) => reason);
    if (!left.length) pass(person, guri.lastId()); // so they are not read again
    const isOpen = guri.screens(person).length > 0;
    const dueAt = ({ at }) => isOpen ? at + UNSEEN_MS : Math.max(at, (closed.get(person) ?? opened) + CLOSED_MS);
    const due = left.filter((one) => dueAt(one) <= now);
    if (!due.length) return left.length ? dueAt(left[0]) : Infinity;
    sending.add(person);
    guri.jobs.set(`away/${person}`, send(person, way, due, recent).finally(() => { sending.delete(person); soon(); }));
    return Infinity;
  }

  function attend() {
    if (guri.stopped) return;
    const next = guri.sql("SELECT a.name, w.bridge, w.message, w.times FROM away w JOIN agents a ON a.id = w.agent WHERE w.bridge <> ''").map(({ name, ...row }) => attendOne(name, row));
    const at = Math.min(...next);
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
    of: (person) => rowOf(person)?.bridge || undefined,
    /** @param {string} [bridge] one where the person has linked their account, or nothing to turn it off. It starts from now */
    set(person, bridge = "") {
      const names = guri.bridges.waysOf(person).map((one) => one.bridge);
      if (bridge && !names.includes(bridge)) throw new Fatal(`it can be ${names.join(", ") || "nothing yet"}: only a service that you linked in the settings and where you have written since`);
      guri.sql("INSERT INTO away (agent, bridge, message) SELECT id, ?, ? FROM agents WHERE name = ? ON CONFLICT (agent) DO UPDATE SET bridge = excluded.bridge, message = excluded.message", bridge, guri.lastId(), person);
      retries.delete(person);
      guri.onChange();
      guri.onSettings();
    },
  };
}
