/**
 * The gateways that a person uses from this computer, each one a workspace. No gateway knows of another one: only the screens keep this list.
 *
 * The window and the terminal have the same one, in workspaces.json, so it is read again each time. A token is never there: it is in the keychain
 * of the system, by the address of its workspace and by the screen.
 */
import { join } from "node:path";
import { UNSAFE, connect, isSafe } from "./client.js";
import { readJson, writeWhole } from "./config.js";
import { Fatal } from "./db.js";
import { invitationOf } from "./secrets.js";

const FILE = "workspaces.json";
const HEALTH_MS = 5_000;

/** @typedef {{ name: string, address: string, person?: string }} Workspace `address` is an origin, or the path of the file of a gateway of this computer */

/** Where the gateway of an address is, as connect() takes it. */
export const whereOf = (address) => address.startsWith("/") ? { url: "http://guri", unix: address } : { url: address };

/** The origin of what a person wrote, which can come without its https. */
function originOf(text) {
  const url = URL.parse(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  if (!text || !url) throw new Fatal("write the address of a guri, like https://guri.example.com, or paste the link of an invitation", 400);
  if (!isSafe(url.origin)) throw new Fatal(`${url.origin} ${UNSAFE}, and use that address`, 400);
  return url.origin;
}

/** What a gateway calls itself. It throws if there is none there. */
async function nameAt(address) {
  const late = Bun.sleep(HEALTH_MS).then(() => { throw new Fatal(`${address} does not answer`); });
  const { ok, name } = await Promise.race([connect(whereOf(address)).call("GET /health"), late]);
  if (ok !== true) throw new Fatal(`there is no guri at ${address}`);
  return name || (address.startsWith("/") ? "This computer" : new URL(address).host);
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
    list: () => read().list,
    /** The one that was in front, or the first one. */
    front() {
      const { list, front } = read();
      return list.find(({ address }) => address === front[screen]) ?? list[0];
    },
    toFront: (address) => save({ front: { ...read().front, [screen]: address } }),
    /** The session of a workspace in this screen. Its token only goes to that address. */
    session: (address) => ({
      read: () => attempt(() => secrets.get(placeOf(address))),
      keep: (token) => attempt(() => secrets.set({ ...placeOf(address), value: token })),
      forget: () => attempt(() => secrets.delete(placeOf(address))),
    }),
    /** Keeps one, in its place if it was there. @param {Workspace} workspace */
    put(workspace) {
      const { list } = read();
      const at = list.findIndex(({ address }) => address === workspace.address);
      save({ list: at < 0 ? [...list, workspace] : list.with(at, { ...list[at], ...workspace }) });
    },
    /**
     * What a person wrote to add one: the link of an invitation, or an address. Nothing is kept yet.
     * @param {string} text
     * @returns {Promise<Workspace & { code?: string }>}
     */
    async find(text) {
      const address = originOf(text.match(/https?:\/\/[^\s#]+(?=\/?#invite=)/i)?.[0] ?? text.trim());
      const code = /#invite=/i.test(text) ? invitationOf(text, { url: address }) : undefined;
      return { name: await nameAt(address), address, code };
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
    /** Closes its session in this screen and takes it out of the list. The account stays there. @returns {Promise<boolean>} whether its gateway answered: if not, the session is still open there */
    async leave(address) {
      const session = api.session(address);
      const gateway = connect(whereOf(address));
      gateway.token = await session.read() ?? undefined;
      const closed = !gateway.token || await gateway.call("DELETE /sessions/:id", { id: "current" }).then(() => true, ({ status }) => status === 401);
      await session.forget();
      save({ list: read().list.filter((one) => one.address !== address) });
      return closed;
    },
    /** Moves one to a place of the list, from 0. */
    move(address, to) {
      const { list } = read();
      const one = list.find((other) => other.address === address);
      if (one) save({ list: list.filter((other) => other !== one).toSpliced(to, 0, one) });
    },
  };
  return api;
}
