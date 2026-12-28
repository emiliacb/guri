/**
 * What Google says of who logs in, with OpenID Connect: https://developers.google.com/identity/openid-connect/openid-connect
 * The person comes back with a code, which is changed for an ID token. It is only believed if Google signed it, for this client and for this login.
 */
import { createHash, createPublicKey, verify } from "node:crypto";
import { Fatal } from "guri";

const GOOGLE = "https://accounts.google.com";
const ASK_MS = 10_000;
const KEPT_MS = 3_600_000; // what Google publishes: its addresses and its keys
const KEYS_MS = 60_000; // between two times that the keys are asked for because one is not there
const LATE_S = 60; // what the clocks can differ
const SCOPE = "openid email"; // only who they are. The access token that comes too is not used

/** @type {Map<string, { at: number, data: any }>} what was asked for, by address */
const published = new Map();

const hashOf = (text) => createHash("sha256").update(text).digest("base64url");
const listOf = (value) => [value ?? []].flat();
const domainsOf = (value) => listOf(value).flatMap((one) => one.split(",")).map((one) => one.trim()).filter(Boolean);

/** It never follows a redirect, and never says what was sent: it can have the secret. */
async function ask(url, options) {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(ASK_MS), ...options }).catch(() => { throw new Error("Google does not answer. Try again in a moment"); });
  return { ok: response.ok, data: await response.json().catch(() => ({})) };
}

/** @param {number} age how old it can be */
async function read(url, age = KEPT_MS) {
  const kept = published.get(url);
  if (kept && Date.now() - kept.at < age) return kept.data;
  const { ok, data } = await ask(url);
  if (!ok) throw new Error("Google does not answer. Try again in a moment");
  published.set(url, { at: Date.now(), data });
  return data;
}

/** The addresses of Google. `issuer` is only another one in the tests. */
async function addresses({ issuer = GOOGLE }) {
  const data = await read(`${issuer}/.well-known/openid-configuration`);
  if (data.issuer !== issuer) throw new Error("what Google publishes of itself is not of Google");
  return data;
}

/**
 * The address where the person chooses their account.
 * @param {{ client_id: string, domain?: string | string[], issuer?: string }} settings
 * @param {{ redirect: string, state: string, nonce: string, verifier: string }} login
 */
export async function addressFor(settings, { redirect, state, nonce, verifier }) {
  const { authorization_endpoint } = await addresses(settings);
  const url = new URL(authorization_endpoint);
  const domains = domainsOf(settings.domain);
  const params = {
    client_id: settings.client_id, redirect_uri: redirect, response_type: "code", scope: SCOPE, state, nonce,
    code_challenge: hashOf(verifier), code_challenge_method: "S256", prompt: "select_account",
    ...(domains.length === 1 && { hd: domains[0] }), // it only chooses what Google offers: readToken() is what checks it
  };
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  return url.href;
}

const WRONG = {
  invalid_grant: "Google does not take that login anymore. Start again",
  invalid_client: "Google does not know this client ID, or its secret is another one. The README of oauth-google says how to write them",
  redirect_uri_mismatch: "Google does not have the address of this guri among the redirect URIs of the client",
};

/** @returns {Promise<string>} the ID token */
async function tokenFor(settings, secret, code, { redirect, verifier }) {
  const { token_endpoint } = await addresses(settings);
  const body = new URLSearchParams({ client_id: settings.client_id, client_secret: secret, code, code_verifier: verifier, grant_type: "authorization_code", redirect_uri: redirect });
  const { ok, data } = await ask(token_endpoint, { method: "POST", body });
  if (ok && typeof data.id_token === "string") return data.id_token;
  throw new Fatal(WRONG[data.error] ?? "Google did not say who you are. Start again", 403);
}

/** The public key with that name. Google changes them, so one that is not there is asked for again, but not each time. */
async function keyFor(settings, kid) {
  const { jwks_uri } = await addresses(settings);
  const find = ({ keys }) => listOf(keys).find((key) => key.kid === kid && key.kty === "RSA" && (key.use ?? "sig") === "sig");
  return find(await read(jwks_uri)) ?? find(await read(jwks_uri, KEYS_MS));
}

/** @returns {Promise<Record<string, any>>} what the token says, once all of it is right */
async function readToken(settings, token, nonce) {
  const refuse = (why) => { throw new Fatal(`what Google answered cannot be believed: ${why}. Start again`, 403); };
  const parts = token.split(".");
  let header;
  let claims;
  try { [header, claims] = parts.slice(0, 2).map((part) => JSON.parse(Buffer.from(part, "base64url").toString())); } catch {}
  if (parts.length !== 3 || !header || !claims) refuse("it is not a token");
  if (header.alg !== "RS256") refuse("it is not signed as Google does"); // what the token says never chooses how it is checked
  const key = await keyFor(settings, header.kid);
  if (!key || !verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key, format: "jwk" }), Buffer.from(parts[2], "base64url"))) refuse("the signature is not of Google");

  const { issuer = GOOGLE, client_id: client } = settings;
  if (claims.iss !== issuer && !(issuer === GOOGLE && claims.iss === "accounts.google.com")) refuse("Google did not make it");
  if (String(listOf(claims.aud)) !== client || (claims.azp !== undefined && claims.azp !== client)) refuse("it is for another program");
  if (!(Number(claims.exp) + LATE_S > Date.now() / 1_000)) refuse("it is too old");
  if (claims.nonce !== nonce) refuse("it is of another login");
  if (typeof claims.sub !== "string" || !claims.sub) refuse("it does not say whose it is");
  return claims;
}

/**
 * Who came back with a code.
 * @returns {Promise<{ account: string, label: string }>} `account` is what Google never changes or gives to somebody else. The `label`, the email, can be both, so it is only to show
 */
export async function whoIs(settings, secret, code, login) {
  const { sub, email, hd } = await readToken(settings, await tokenFor(settings, secret, code, login), login.nonce);
  const domains = domainsOf(settings.domain).map((domain) => domain.toLowerCase());
  if (domains.length && !domains.includes(String(hd ?? "").toLowerCase())) throw new Fatal(`only the accounts of ${domains.join(", ")} can be used here`, 403);
  return { account: sub, label: String(email ?? "an account of Google").replace(/\p{C}/gu, "").slice(0, 100) };
}
