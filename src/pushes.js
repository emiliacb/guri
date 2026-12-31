/**
 * The sessions that are told of what is new while their screen is closed. The plugin of a UI says how, with two paths: `<ui>/ui/key` gives what
 * its screen needs to say where it can be told, and `<ui>/ui/tell` tells it there. What the screen says is in the row of its session, as
 * schema.sql says of `push`, so it ends with it. away.js decides who is told, when and of what.
 *
 * It is of the browser and the row is of a login, so the same one can come back in another session: of the same person it moves there, and
 * it ends when anybody else logs in there.
 */
import { Fatal } from "./db.js";
import { SESSION_MS } from "./sessions.js";

const MAX_TO = 2_000; // characters

/** @returns {{ id: number, person: string, ui: string, to: any, told: number }[]} by the `id` of their session */
export const pushesOf = (guri) => guri.sql("SELECT id, agent AS person, push FROM sessions WHERE push IS NOT NULL AND used > ?", Date.now() - SESSION_MS)
  .map(({ push, ...row }) => ({ ...row, ...JSON.parse(push) }));

const save = (guri, id, push) => guri.sql("UPDATE sessions SET push = ? WHERE id = ?", push && JSON.stringify(push), id);
/** The ones with that `to`: it can have moved to another session meanwhile. */
const withIt = (guri, to) => pushesOf(guri).filter((one) => JSON.stringify(one.to) === JSON.stringify(to));

/** They were told up to a message. It never goes back. */
export function passPush(guri, to, message) {
  for (const { id, person: _, ...push } of withIt(guri, to)) if (push.told < message) save(guri, id, { ...push, told: message });
}
export const endPush = (guri, to) => withIt(guri, to).forEach(({ id }) => save(guri, id, null));

/** @returns {Promise<boolean>} whether that session is told from now on */
async function put(guri, { ui, to, press, login, message }, { person, screen: { id } }) {
  if (!to) {
    save(guri, id, null);
    return false;
  }
  if (JSON.stringify(to).length > MAX_TO) throw new Fatal("that is too long to be where a browser is told", 400);
  if ((await guri.call(`${ui}/ui/tell`, { to })).gone) throw new Fatal("guri does not know the push service of this browser: it notifies you only while it is open", 400);
  const had = withIt(guri, to);
  if (!press && !login && had.some((one) => one.person !== person)) return false; // an old tab does not end the one of who is in now
  const mine = had[0]?.person === person ? had[0] : pushesOf(guri).find((one) => one.id === id);
  for (const one of had) if (one.id !== id) save(guri, one.id, null);
  if (!press && !mine) return false;
  const last = guri.lastId();
  save(guri, id, { ui, to, told: press ? last : Math.max(mine.told, Math.min(Number(message) || 0, last)) });
  guri.attention.away.soon();
  return true;
}

/** @param {import("./guri.js").Guri} guri */
export function pushPaths(guri) {
  const check = (ui) => { if (!guri.paths.has(`${ui}/ui/tell`)) throw new Fatal(`${ui} cannot be told while it is closed`, 404); };
  return {
    "GET /sessions/current/push": {
      by: "guest", params: ["ui"], help: "whether this session is told of what is new while its screen, which is of that ui, is closed, and the key that a browser needs for it",
      async run({ ui }, { screen }) {
        check(ui);
        return { ...await guri.call(`${ui}/ui/key`), on: pushesOf(guri).some(({ id }) => id === screen.id) };
      },
    },
    "PUT /sessions/current/push": {
      by: "guest", params: ["ui", "to?", "press?", "login?", "message?"], help: "say where this session is told while its screen is closed. With press it begins now. Without it, only what this person had turned on goes on. With login they just logged in there, so what anybody else had turned on there ends. With message they were already told up to that one. Without to it ends",
      async run(input, who) {
        check(input.ui);
        return { on: await put(guri, input, who) };
      },
    },
  };
}
