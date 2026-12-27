/**
 * The login of a person in a server on the network that asks for one, with OAuth. The SDK finds who gives it, registers guri there and
 * changes the code for the tokens. Here is what it needs from guri: where the tokens are, and the way of the person through their browser.
 *
 * The page where they come back can be opened by anybody, also by somebody who was sent a login that another person started. So nothing is
 * done until whoever is there has read whose guri gets their account and says that it is right.
 */
import { randomBytes } from "node:crypto";
import { Fatal } from "guri";
import { fetchFor } from "./remote.js";
import { saveSecret, waiting } from "./secret.js";

const LOGIN_MS = 10 * 60_000;
const QUIET = { debug() {}, info() {}, warn() {}, error() {}, log() {} }; // it would print what the server answers
const PAGE = { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };
const newId = () => randomBytes(24).toString("base64url");

/** @typedef {{ client?: object, tokens?: object }} Account what is kept for a server: who guri is there, and what lets it in */
/** @typedef {{ id: string, state: string, person: string, server: object, dir: string, provider: object, until: number, link?: string, back?: URLSearchParams, sure?: string }} Login */
/** @type {Set<Login>} the ones that a person has not ended yet */
const logins = new Set();
/** @type {Map<string, Promise<object>>} by the token that each one spends */
const refreshing = new Map();

const isOf = (login, who, server) => login.dir === who.dir && login.person === who.person && login.server.name === server.name;
export const forgetLogin = (who, server) => { for (const login of logins) if (isOf(login, who, server)) logins.delete(login); };
const waitFor = (login, url) => waiting(`${login.person} has to log in to the MCP server ${login.server.name}, in their browser: ${url}/mcp/login/${login.id} . The link lasts ${LOGIN_MS / 60_000} minutes and is only for ${login.person}`);

/** Throws if its person was already asked to log in. Asking again would register guri there each time. */
export function checkLogin(who, server) {
  for (const login of logins) {
    if (login.until < Date.now()) logins.delete(login);
    else if (isOf(login, who, server)) throw waitFor(login, who.url);
  }
}

/** Two requests at once can find that the token ended. Some servers close the account if the same one is spent twice. */
const once = (fetch) => async (address, init) => {
  const body = init?.body instanceof URLSearchParams ? init.body : new URLSearchParams();
  const token = body.get("grant_type") === "refresh_token" && body.get("refresh_token");
  if (!token) return fetch(address, init);
  if (!refreshing.has(token)) refreshing.set(token, fetch(address, init).then(async (response) => ({ text: await response.text(), status: response.status, headers: response.headers })).finally(() => refreshing.delete(token)));
  const { text, ...rest } = await refreshing.get(token);
  return new Response(text, rest);
};

/**
 * What the SDK needs to log in to a server and to stay in.
 * @param {Account} account it changes with what the SDK gets
 * @param {(secret: string) => void} onSecret what is kept is another one, because the server gave other tokens
 */
export function optionsOf(who, server, account, onSecret) {
  const { url } = who;
  const redirect = `${url}/mcp/callback`;
  const login = { id: newId(), state: newId(), person: who.person, server, dir: who.dir, until: 0 };
  let verifier;
  let found;

  login.provider = {
    redirectUrl: redirect,
    clientMetadata: { client_name: "guri", redirect_uris: [redirect] },
    sdkLogger: QUIET,
    clientInformation: () => account.client,
    saveClientInformation: (client) => { account.client = client; },
    tokens: () => account.tokens,
    async saveTokens(tokens) {
      account.tokens = tokens;
      const secret = JSON.stringify({ oauth: account });
      onSecret(secret);
      await saveSecret(who, server, secret);
    },
    invalidateCredentials(what) {
      if (what === "all" || what === "client") delete account.client;
      if (what === "all" || what === "tokens") delete account.tokens;
    },
    state: () => login.state,
    saveCodeVerifier: (given) => { verifier = given; },
    codeVerifier: () => verifier,
    discoveryState: () => found,
    saveDiscoveryState(given) {
      if (!url && !account.tokens) throw new Fatal("it asks its person to log in, and this gateway has no address for a browser: config.json needs server.listen, and server.url if it is on another computer");
      found = given;
    },
    redirectToAuthorization(link) {
      if (!/^https?:$/.test(link.protocol)) throw new Fatal("it sends its person to log in to something that is not a web page");
      Object.assign(login, { link: link.href, until: Date.now() + LOGIN_MS });
      logins.add(login);
      throw waitFor(login, url);
    },
  };
  return { authProvider: login.provider, fetch: once(fetchFor(server.near)) };
}

// ─── The browser ─────────────────────────────────────────────────────────────────────────────────

const page = (title, body, status = 200) => new Response(`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>
<style>:root { color-scheme: light dark } body { max-width: 34rem; margin: 20vh auto; padding: 0 1.5rem; font: 16px/1.5 system-ui }</style>
<h1>${title}</h1>
${body}
</html>
`, { status, headers: PAGE });
const gone = () => page("This login is over", "<p>It was done already, or too much time passed. Ask guri again for a link.</p>", 410);
const pending = (dir, field, value) => value ? [...logins].find((login) => login.dir === dir && login[field] === value && login.until > Date.now()) : undefined;

/** GET /mcp/login/:id. A bot writes this link and not the one of the server, which is so long that it could change it. */
export function login({ id }, { dir }) {
  const found = pending(dir, "id", id);
  return found ? new Response(null, { status: 302, headers: { location: found.link } }) : gone();
}

/** GET /mcp/callback, where the server sends the person back, and again when they say that it is right. */
export async function callback({ state, code, iss, sure }, { dir }) {
  const found = sure ? pending(dir, "sure", sure) : pending(dir, "state", state);
  if (!found) return gone();
  const { person, server, provider } = found;
  const name = Bun.escapeHTML(server.name);

  if (sure) {
    logins.delete(found);
    try {
      const { StreamableHTTPClientTransport } = await import("./sdk.js");
      await new StreamableHTTPClientTransport(new URL(server.url), { authProvider: provider, fetch: fetchFor(server.near) }).finishAuth(found.back);
    } catch { return page("It did not work", `<p>${name} did not let guri in. Ask guri again for a link.</p>`, 502); } // what went wrong is in words of the server
    return page("Done", `<p>${Bun.escapeHTML(person)} can use ${name} in guri now. Close this page and go back there.</p>`);
  }
  if (!code) {
    logins.delete(found);
    return page("Nothing was given", `<p>${name} did not give guri access.</p>`);
  }
  found.back = new URLSearchParams({ code, state, ...(iss && { iss }) });
  found.sure = newId();
  return page(`Is this guri of ${Bun.escapeHTML(person)} yours?`, `<p>The bots of <strong>${Bun.escapeHTML(person)}</strong> will be able to use your account of ${name}, at ${Bun.escapeHTML(new URL(server.url).host)}. If you are not ${Bun.escapeHTML(person)}, or you did not ask for this, close this page.</p>
<p><a href="/mcp/callback?sure=${found.sure}">Yes, I am ${Bun.escapeHTML(person)}</a></p>`);
}
