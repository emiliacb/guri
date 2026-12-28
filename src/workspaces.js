/**
 * The gateways that a person uses from this computer, each one a workspace. No gateway knows of another one: only the screens keep this list.
 *
 * The window and the terminal have the same one, in workspaces.json, so it is read again each time. A token is never there: it is in the keychain
 * of the system, by the address of its workspace and by the screen.
 */
import { join } from "node:path";
import { UNSAFE, connect, isSafe, nameFor, ownName, tellApart, whereOf } from "./client.js";
import { readJson, writeWhole } from "./config.js";
import { Fatal } from "./db.js";
import { invitationOf } from "./secrets.js";

const FILE = "workspaces.json";
const HEALTH_MS = 5_000;

/** @typedef {{ name?: string, address: string, person?: string }} Workspace `name` is what its gateway calls itself, and `address` is an origin, or the path of the file of a gateway of this computer */

/** The origin of what a person wrote, which can come without its https. */
function originOf(text) {
  const url = URL.parse(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  if (!text || !url) throw new Fatal("write the address of a guri, like https://guri.example.com, or paste the link of an invitation", 400);
  if (!isSafe(url.origin)) throw new Fatal(`${url.origin} ${UNSAFE}, and use that address`, 400);
  return url.origin;
}

/**
 * Looks whether there is a gateway, for a limited time, because one can take the connection and never answer.
 * @returns {Promise<{ name?: string }>} what it calls itself
 */
async function reach(address) {
  const { url, unix } = whereOf(address);
  const fail = (message) => { throw Object.assign(new Fatal(message), { away: true }); };
  const silent = unix ? "the gateway is not running. Open it in another terminal: guri gateway" : `${address} does not answer`;
  const response = await fetch(`${url}/health`, { unix, signal: AbortSignal.timeout(HEALTH_MS) }).catch(() => fail(silent));
  if (response.status >= 500) fail(silent); // a proxy whose gateway is not there
  const { ok, name } = await response.json().catch((error) => error instanceof SyntaxError ? {} : fail(silent));
  if (ok !== true) fail(`there is no guri at ${address}`);
  return { name: ownName(name) };
}

/**
 * @param {string} dir the folder of the data of this computer
 * @param {{ get: Function, set: Function, delete: Function }} secrets Bun.secrets
 * @param {string} screen the name of the one that asks, because each one has its own sessions
 */
export function createWorkspaces(dir, secrets, screen) {
  const path = join(dir, FILE);
  /** @returns {{ list: Workspace[], front: Record<string, string> }} `front` is the address that each screen had in front the last time */
  const read = () => ({ list: [], front: {}, ...readJson(path) });
  const save = (changes) => writeWhole(path, `${JSON.stringify({ ...read(), ...changes }, null, 2)}\n`, 0o600);
  const placeOf = (address) => ({ service: `guri ${screen}`, name: address });
  /** Without a keychain a screen works, and asks for the password each time. */
  const attempt = (what) => what().catch((error) => console.error(`the keychain: ${error.message}`));

  const api = {
    /** As reach(), and keeps the name that it gives. */
    async reach(address) {
      const found = await reach(address);
      api.named(address, found.name);
      return found;
    },
    /** What a gateway calls itself now. One that is not in the list is not put there, because the person can have left it meanwhile. */
    named(address, name) {
      const { list } = read();
      const at = list.findIndex((one) => one.address === address);
      if (at >= 0 && list[at].name !== name) save({ list: list.with(at, { ...list[at], name }) });
    },
    /** With the names as they are read. */
    list: () => tellApart(read().list.map((one) => ({ ...one, name: one.name ?? nameFor(one.address) }))),
    /** The one that this screen had in front, if it had one. */
    front() {
      const { list, front } = read();
      return list.find(({ address }) => address === front[screen]);
    },
    toFront: (address) => save({ front: { ...read().front, [screen]: address } }),
    /** The session of a workspace in this screen. Its token only goes to that address. */
    session: (address) => ({
      read: () => attempt(() => secrets.get(placeOf(address))),
      keep: (token) => attempt(() => secrets.set({ ...placeOf(address), value: token })),
      forget: () => attempt(() => secrets.delete(placeOf(address))),
    }),
    /** Keeps one, in its place if it was there. @param {Workspace} workspace */
    put({ address, name, ...more }) {
      const { list } = read();
      const at = list.findIndex((one) => one.address === address);
      const one = { ...list[at], name, address, ...more };
      save({ list: at < 0 ? [...list, one] : list.with(at, one) });
    },
    /** One place before or after. @param {1 | -1} step */
    move(address, step) {
      const { list } = read();
      const at = list.findIndex((one) => one.address === address);
      if (at >= 0 && list[at + step]) save({ list: list.with(at, list[at + step]).with(at + step, list[at]) });
    },
    /**
     * What a person wrote to add one: the link of an invitation, or an address. Nothing is kept yet.
     * @param {string} text
     * @returns {Promise<Workspace & { code?: string }>}
     */
    async find(text) {
      const address = originOf(text.match(/https?:\/\/[^\s#]+(?=\/?#invite=)/i)?.[0] ?? text.trim());
      const code = /#invite=/i.test(text) ? invitationOf(text, { url: address }) : undefined;
      const { name } = await reach(address);
      return { name, address, code };
    },
    /** Logs in to one that find() gave, and keeps it with its session. */
    async add({ name, address, code }, { person, password, device }) {
      const gateway = connect(whereOf(address));
      if (code) await gateway.call("PUT /agents/:name/password", { name: person, password, code });
      const { token } = await gateway.call("POST /sessions", { name: person, password, device });
      await api.session(address).keep(token);
      api.put({ name, address, person });
      return token;
    },
    /** Takes it out of the list and closes its session in this screen. The account stays there. @returns {Promise<{ closed: Promise<boolean> }>} once it is out, with whether its gateway answered: if not, the session is still open there */
    async leave(address) {
      const session = api.session(address);
      const gateway = connect(whereOf(address));
      gateway.token = await session.read() ?? undefined;
      await session.forget();
      save({ list: read().list.filter((one) => one.address !== address) });
      const close = async () => {
        await reach(address);
        await gateway.call("DELETE /sessions/:id", { id: "current" });
      };
      return { closed: gateway.token ? close().then(() => true, ({ status }) => status === 401) : Promise.resolve(true) };
    },
  };
  return api;
}
