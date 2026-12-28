/**
 * The GitHub App of each agent: what is known of it, its key, and how something is asked to GitHub. github.json, in the folder of the data, has
 * no secret. The key is kept as src/kept.js says, for the owner: it can only be read after they log in, and only this plugin gets it.
 */
import { createSign } from "node:crypto";
import { join } from "node:path";
import { Fatal, cut, readJson, writeWhole } from "guri";

const REQUEST_MS = 10_000;
const API_VERSION = "2026-03-10";

/** @typedef {{ slug: string, client: string, owner: { login: string, id: number }, user?: number, people?: string[] }} App `owner` is the account of GitHub that has it, `user` the number of its bot there, and `people` who else can make the agent use it, each as personKey() */

const fileOf = (dir) => join(dir, "github.json");
const read = (dir) => readJson(fileOf(dir));
/** With when the name was taken from somebody else, because who has it after is another person. */
export const personKey = (holder, removed) => [holder, removed].filter(Boolean).join("/");
/** Where GitHub is. The file only says another place for a false one. */
export const placesOf = (dir) => ({ web: "https://github.com", api: "https://api.github.com", ...read(dir) });

/** @returns {App | undefined} */
export const appOf = (dir, agent) => Object.entries(read(dir).apps ?? {}).find(([name]) => name === agent)?.[1];

/** @param {App} [app] nothing to forget it */
export function saveApp(dir, agent, app) {
  const all = read(dir);
  writeWhole(fileOf(dir), `${JSON.stringify({ ...all, apps: { ...all.apps, [agent]: app } }, null, 2)}\n`, 0o600);
}

/** Forgets the apps of the agents that are not among these, and lets only `person` use the others. */
export function keepApps(dir, agents, person) {
  const { apps = {}, ...rest } = read(dir);
  const kept = Object.entries(apps).filter(([agent]) => agents.includes(agent)).map(([agent, app]) => [agent, { ...app, people: app.people?.filter((one) => one === person) }]);
  writeWhole(fileOf(dir), `${JSON.stringify({ ...rest, apps: Object.fromEntries(kept) }, null, 2)}\n`, 0o600);
}

export const nameOf = ({ slug }) => `${slug}[bot]`;
export const installLink = (dir, { slug }) => `${placesOf(dir).web}/apps/${slug}/installations/new`;

const secretOf = (agent) => `github/${agent}`;
export const saveKey = ({ call }, agent, secret) => call("secret/save", { name: secretOf(agent), secret, owner: true });

/** What proves for some minutes that it is the app who asks. */
export async function signedBy({ call, owner }, agent, { client }) {
  const { text: key } = await call("secret/read", { name: secretOf(agent), owner: true });
  if (!key) throw new Fatal(`the key of the GitHub App of ${agent} is not here anymore. ${owner} has to disconnect it in the settings, in Team, and connect it again`);
  const now = Math.floor(Date.now() / 1_000);
  const text = [{ alg: "RS256", typ: "JWT" }, { iat: now - 60, exp: now + 540, iss: client }].map((part) => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".");
  return `${text}.${createSign("RSA-SHA256").update(text).sign(key, "base64url")}`;
}

/** @returns {Promise<any>} what GitHub answers. An error has its status in `code`: in `status` it would be the one of the gateway, and a 401 closes a screen */
export async function ask({ dir }, method, path, { token, body } = {}) {
  const response = await fetch(placesOf(dir).api + path, {
    method,
    redirect: "error", // the token is only for GitHub
    signal: AbortSignal.timeout(REQUEST_MS),
    headers: { accept: "application/vnd.github+json", "user-agent": "guri", "x-github-api-version": API_VERSION, ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  }).catch(() => { throw new Error("GitHub does not answer"); });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Fatal(`GitHub answered ${response.status}: ${cut(String(answer.message ?? "nothing else"), 300)}`), { code: response.status });
  return answer;
}

/** The number of the bot of an app, which its commits need to be shown as its own. Anybody can ask for it. */
export const userOf = (who, app, token) => ask(who, "GET", `/users/${encodeURIComponent(nameOf(app))}`, { token }).then(({ id }) => id, () => undefined);
