/**
 * How an agent gets its GitHub App: a page of the gateway sends the browser of the owner to GitHub with the app already filled in, and GitHub
 * sends it back with a code that is changed for the key. GitHub never has to reach the gateway: only that browser does.
 *
 * The pages can be opened by anybody, because a browser that comes from GitHub has no token of guri. What says who it is for is the `id` of the
 * link and the `state`, which only the owner got: never something else in the address.
 */
import { randomBytes } from "node:crypto";
import { Fatal, page } from "guri";
import { userName } from "guri/ui";
import { appOf, ask, installLink, placesOf, saveApp, saveKey, userOf } from "./apps.js";

const LINK_MS = 60 * 60_000; // what GitHub gives for all of it
const MAX_NAME = 34; // characters that GitHub takes for the name of an app
const HOME = "https://github.com/emiliacb/guri"; // GitHub wants a page of the app, and shows it there
export const PERMISSIONS = { contents: "write", issues: "write", pull_requests: "write", metadata: "read" };
export const NO_ADDRESS = 'GitHub sends your browser back to the gateway, and this gateway has no address for a browser. If guri runs without its web, turn it on; if you open it from another computer, write its address in Advanced of the settings. Then open the gateway again';

/** @type {Map<string, { dir: string, agent: string, organization?: string, state: string, until: number }>} by the id of the link, the ones that nobody has ended yet */
const links = new Map();
const newId = () => randomBytes(24).toString("base64url");
const isHere = (url) => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(url).hostname);

function find(dir, check) {
  for (const [id, { until }] of links) if (until < Date.now()) links.delete(id);
  return [...links].find(([id, link]) => link.dir === dir && check(id, link)) ?? [];
}

/** POST /github/apps/:agent */
export async function connect({ agent, organization }, { dir, owner, url, call }) {
  const agents = await call("GET /agents");
  if (!agents.some(({ name, model }) => name === agent && model)) throw new Fatal(`there is no agent called ${agent}`, 404);
  if (appOf(dir, agent)) throw new Fatal(`${userName(agent)} already has its GitHub App. Disconnect it first`, 409);
  if (organization && !/^[A-Za-z0-9-]{1,39}$/.test(organization)) throw new Fatal("write the name of the organization as it is in its address in GitHub", 400);
  if (!url) throw new Fatal(NO_ADDRESS, 409);
  const [before] = find(dir, (_, link) => link.agent === agent);
  links.delete(before);
  const id = newId();
  links.set(id, { dir, owner, agent, organization, state: newId(), until: Date.now() + LINK_MS });
  const link = `${url}/github/connect/${id}`;
  const [where, more] = isHere(url) ? [" on the computer of the gateway", " To open it from another one, write the address of this guri in Advanced of the settings."] : ["", ""];
  return { copy: link, text: `Open this link in your browser${where}:\n${link}\nIt is only for you, and it lasts an hour.${more}` };
}

// ─── The browser ─────────────────────────────────────────────────────────────────────────────────

const gone = () => page("This link is over", "<p>It was used already, or too much time passed. Get another one in the settings of guri, in Team.</p>", { status: 410 });

/** GET /github/connect/:id. GitHub only takes the app from a form. */
export function start({ id }, { dir, owner, url }) {
  const [, link] = find(dir, (one, link) => one === id && link.owner === owner);
  if (!link) return gone();
  const { agent, organization, state } = link;
  const { web } = placesOf(dir);
  const manifest = {
    name: `${agent}-${owner}`.slice(0, MAX_NAME), url: HOME, description: `The agent ${agent} of guri`, public: false,
    redirect_url: `${url}/github/callback`, setup_url: `${url}/github/installed`, default_permissions: PERMISSIONS,
  };
  const action = `${web}${organization ? `/organizations/${organization}` : ""}/settings/apps/new?state=${state}`;
  return page(`Connect ${userName(agent)} to GitHub`, `<p>GitHub makes an app that is only of ${userName(agent)}, in ${organization ? `the organization ${organization}` : "your account"}. You can change its name there: nobody else in GitHub can have the same one. Then you choose its repositories.</p>
<p>It will be able to write code, issues and pull requests in them, and nothing else.</p>
<form method="post" action="${Bun.escapeHTML(action)}"><input type="hidden" name="manifest" value="${Bun.escapeHTML(JSON.stringify(manifest))}"><button>Continue to GitHub</button></form>
<p>If GitHub asks you to log in, come back here after that and press it again.</p>`, { action: new URL(web).origin });
}

/** GET /github/callback, where GitHub sends the browser with the code */
export async function callback({ state, code }, who) {
  const { dir, owner, call } = who;
  const [id, link] = state && code ? find(dir, (_, one) => one.state === state && one.owner === owner) : [];
  if (!link) return gone();
  links.delete(id); // the code works once
  const { agent } = link;
  let app;
  try {
    const { slug, client_id: client, pem, owner: { login, id: number } } = await ask(who, "POST", `/app-manifests/${encodeURIComponent(code)}/conversions`);
    if (!/^[\w-]+$/.test(slug)) throw new Error("it is not the name of an app");
    app = { slug, client, owner: { login, id: number } };
    await saveKey(who, agent, pem);
    saveApp(dir, agent, { ...app, user: await userOf(who, app) });
  } catch {
    return page("It did not work", `<p>${userName(agent)} is not connected. If GitHub already made the app, delete it there, in Settings, Developer settings, GitHub Apps. Then get another link in the settings of guri, in Team.</p>`, { status: 502 });
  }
  await call("view/refresh", { path: "GET /settings" });
  return new Response(null, { status: 302, headers: { location: installLink(dir, app) } });
}

/** GET /github/installed. What GitHub says in the address can be written by anybody, so nothing is done with it. */
export const installed = () => page("Done", "<p>The agent can use the repositories that you chose. Close this page and go back to guri.</p>");
