/**
 * Another way to log in: with an account of Google that its person linked before. Google only says which account it is, and guri who comes in.
 *
 * A screen asks for a login, and gets an address for the browser and a ticket. Google sends the browser back with a code, to the callback, which takes
 * it to that screen without using it. The screen gives both, and gets what POST /sessions gives. One without the other is worth nothing: the address
 * can be sent to somebody else, and what the browser brings can be put in the browser of another person.
 */
import { randomBytes } from "node:crypto";
import { Fatal } from "guri";
import { addressFor, whoIs } from "./google.js";
import { CALLBACK, siteFor } from "./sites.js";

export { client, saveClient, setup, step } from "./setup.js";

const WAY = "google";
const LOGIN_MS = 10 * 60_000;
const MAX_LOGINS = 1_000; // that nobody finished
const MAX_EACH = 20; // of them, from one address

/** @typedef {{ state: string, nonce: string, verifier: string, ticket: string, redirect: string, port?: number, person?: string, screen?: number, address?: string, device?: string, until: number }} Login with a `person` it links their account */
/** @type {Map<string, Login>} the ones that are not finished, by `state` */
const logins = new Map();

const newSecret = () => randomBytes(32).toString("base64url");

function forgetOld(address) {
  for (const { state, until } of logins.values()) if (until < Date.now()) logins.delete(state);
  const same = [...logins.values()].filter((one) => one.address === address);
  for (const { state } of same.slice(0, Math.max(0, same.length - MAX_EACH + 1))) logins.delete(state);
  if (logins.size >= MAX_LOGINS) throw new Fatal("too many people are logging in. Try again in a moment", 429);
}

async function start(input, who) {
  const { person, screen, address, settings, key, call } = who;
  const port = input.port === undefined ? undefined : Number(input.port);
  if (!key || !settings.client_id) throw new Fatal("the login with Google is not ready: it lacks its client ID or its client secret. Whoever opened this guri has to finish its steps, in Login with Google of the settings", 409);
  if (port !== undefined && !(Number.isInteger(port) && port > 0 && port < 65_536)) throw new Fatal("port is a number", 400);
  const redirect = siteFor({ at: input.at, port }, who) + CALLBACK;
  if (person && !input.password) throw new Fatal("write your password to link an account", 400);
  if (person) await call("login/check", { password: input.password });

  forgetOld(address);
  const login = { state: newSecret(), nonce: newSecret(), verifier: newSecret(), ticket: newSecret(), redirect, port, person, screen: screen?.id, address, device: input.device && String(input.device), until: Date.now() + LOGIN_MS };
  logins.set(login.state, login);
  return { url: await addressFor(settings, login), ticket: login.ticket };
}

async function finish({ ticket, answer }, { person, screen, settings, key, call }) {
  const login = [...logins.values()].find((one) => one.ticket === ticket);
  if (!login || login.until < Date.now()) throw new Fatal("that login is not valid anymore. Start again", 403);
  logins.delete(login.state); // whatever comes next, it was used
  const given = new URLSearchParams(String(answer ?? ""));
  if (login.person !== person || login.screen !== screen?.id) throw new Fatal("somebody else began that login. Start again", 403);
  if (given.get("state") !== login.state) throw new Fatal("that answer is of another login. Start again", 403);
  if (given.get("error") === "access_denied") throw new Fatal("you did not choose an account of Google", 403);
  if (!given.get("code")) throw new Fatal("Google did not say who you are. Start again", 403);
  const { account, label } = await whoIs(settings, key, given.get("code"), login);
  return person ? call("login/link", { way: WAY, account, label }) : call("login/open", { way: WAY, account, device: login.device });
}

export const login = (input, who) => input.ticket ? finish(input, who) : start(input, who);

const escaped = (text) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const page = (body, head = "", status = 200) => new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">${head}<title>guri</title><p>${body}</p></html>`, { status, headers: { "content-type": "text/html; charset=utf-8" } });

/**
 * Takes what Google answered to who began. It only goes to this same site, or to the port of a terminal on the computer of the browser. It is a page and
 * not a redirect because a web on a server apart passes only pages on.
 */
export function callback({ state, code, error }) {
  const login = logins.get(String(state));
  if (!login || login.until < Date.now()) return page("That login is not valid anymore. Go back to guri and start again.", "", 403);
  const answer = new URLSearchParams({ state: login.state, ...(code ? { code: String(code) } : { error: String(error ?? "") }) });
  const place = escaped(`${login.port ? `http://127.0.0.1:${login.port}/?login=` : "/#login="}${encodeURIComponent(answer)}`);
  return page(`<a href="${place}">Go on to guri</a>`, `<meta http-equiv="refresh" content="0;url=${place}">`);
}
