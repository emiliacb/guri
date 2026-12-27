/**
 * How an agent gets its GitHub App: a page of the gateway sends the browser of the owner to GitHub with the app already filled in, and GitHub
 * sends it back with a code that is changed for the key. GitHub never has to reach the gateway: only that browser does.
 *
 * The pages can be opened by anybody, because a browser that comes from GitHub has no token of guri. What says who it is for is the `id` of the
 * link and the `state`, which only the owner got: never something else in the address.
 */
import { randomBytes } from "node:crypto";
import { Fatal } from "guri";
import { appOf, ask, installLink, placesOf, saveApp, saveKey, userOf } from "./apps.js";

const LINK_MS = 60 * 60_000; // what GitHub gives for all of it
const MAX_NAME = 34; // characters that GitHub takes for the name of an app
const HOME = "https://github.com/emiliacb/guri"; // GitHub wants a page of the app, and shows it there
export const PERMISSIONS = { contents: "write", issues: "write", pull_requests: "write", metadata: "read" };
export const NO_ADDRESS = 'GitHub sends your browser back to the gateway, and this gateway has no address for a browser. Put "server": { "listen": "127.0.0.1:4821" } in config.json, and also "url" there if you open guri from another computer, and open the gateway again';

/** @type {Map<string, { dir: string, agent: string, organization?: string, state: string, until: number }>} by the id of the link, the ones that nobody has ended yet */
const links = new Map();
const newId = () => randomBytes(24).toString("base64url");
const isHere = (url) => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(url).hostname);

function find(dir, check) {
  for (const [id, { until }] of links) if (until < Date.now()) links.delete(id);
  return [...links].find(([id, link]) => link.dir === dir && check(id, link)) ?? [];
}

/** POST /github/apps/:agent */
export async function connect({ agent, organization }, { dir, url, call, person }) {
  const agents = await call("GET /agents", {}, { person });
  if (!agents.some(({ name, model }) => name === agent && model)) throw new Fatal(`there is no agent called ${agent}`, 404);
  if (appOf(dir, agent)) throw new Fatal(`@${agent} already has its GitHub App. Disconnect it first`, 409);
  if (organization && !/^[A-Za-z0-9-]{1,39}$/.test(organization)) throw new Fatal("write the name of the organization as it is in its address in GitHub", 400);
  if (!url) throw new Fatal(NO_ADDRESS, 409);
  const [before] = find(dir, (_, link) => link.agent === agent);
  links.delete(before);
  const id = newId();
  links.set(id, { dir, agent, organization, state: newId(), until: Date.now() + LINK_MS });
  const link = `${url}/github/connect/${id}`;
  const [where, more] = isHere(url) ? [" on the computer of the gateway", ' To open it from another one, config.json needs "server.url".'] : ["", ""];
  return { copy: link, text: `Open this link in your browser${where}:\n${link}\nIt is only for you, and it lasts an hour.${more}` };
}

// ─── The browser ─────────────────────────────────────────────────────────────────────────────────

function page(title, body, { status = 200, action = "'none'" } = {}) {
  const policy = `default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action ${action}; frame-ancestors 'none'`;
  return new Response(`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>
<style>:root { color-scheme: light dark } body { max-width: 34rem; margin: 20vh auto; padding: 0 1.5rem; font: 16px/1.5 system-ui } button { font: inherit; padding: .4rem 1rem }</style>
<h1>${title}</h1>
${body}
</html>
`, { status, headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": policy } });
}
const gone = () => page("This link is over", "<p>It was used already, or too much time passed. Get another one in the settings of guri, in Agents.</p>", { status: 410 });

/** GET /github/connect/:id. GitHub only takes the app from a form. */
export function start({ id }, { dir, owner, url }) {
  const [, link] = find(dir, (one) => one === id);
  if (!link) return gone();
  const { agent, organization, state } = link;
  const { web } = placesOf(dir);
  const manifest = {
    name: `${agent}-${owner}`.slice(0, MAX_NAME), url: HOME, description: `The agent ${agent} of guri`, public: false,
    redirect_url: `${url}/github/callback`, setup_url: `${url}/github/installed`, default_permissions: PERMISSIONS,
  };
  const action = `${web}${organization ? `/organizations/${organization}` : ""}/settings/apps/new?state=${state}`;
  return page(`Connect @${agent} to GitHub`, `<p>GitHub makes an app that is only of @${agent}, in ${organization ? `the organization ${organization}` : "your account"}. You can change its name there: nobody else in GitHub can have the same one. Then you choose its repositories.</p>
<p>It will be able to write code, issues and pull requests in them, and nothing else.</p>
<form method="post" action="${Bun.escapeHTML(action)}"><input type="hidden" name="manifest" value="${Bun.escapeHTML(JSON.stringify(manifest))}"><button>Continue to GitHub</button></form>
<p>If GitHub asks you to log in, come back here after that and press it again.</p>`, { action: new URL(web).origin });
}

/** GET /github/callback, where GitHub sends the browser with the code */
export async function callback({ state, code }, who) {
  const { dir, call } = who;
  const [id, link] = state && code ? find(dir, (_, one) => one.state === state) : [];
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
    return page("It did not work", `<p>@${agent} is not connected. If GitHub already made the app, delete it there, in Settings, Developer settings, GitHub Apps. Then get another link in the settings of guri, in Agents.</p>`, { status: 502 });
  }
  call("view/refresh", { path: "GET /settings" });
  return new Response(null, { status: 302, headers: { location: installLink(dir, app) } });
}

/** GET /github/installed. What GitHub says in the address can be written by anybody, so nothing is done with it. */
export const installed = () => page("Done", "<p>The agent can use the repositories that you chose. Close this page and go back to guri.</p>");
