/**
 * How a person gives their account of Google, in their browser: https://developers.google.com/identity/protocols/oauth2/web-server
 *
 * The page where they come back can be opened by anybody, also by somebody who was sent the link that another person asked for. So nothing is done until
 * whoever is there has read whose guri gets their account, and says that it is right.
 */
import { randomBytes } from "node:crypto";
import { Fatal } from "guri";
import { askTokens, read, revoke, save } from "./account.js";
import { clientOf } from "./client.js";
import { GIVES } from "./gives.js";

const ASK = "https://accounts.google.com/o/oauth2/v2/auth";
const LOGIN_MS = 10 * 60_000;
const PAGE = { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };
const newId = () => randomBytes(24).toString("base64url");

/** @typedef {{ id: string, state: string, verifier: string, person: string, dir: string, gives: string[], redirect: string, link: string, until: number, pass?: string, code?: string, sure?: string }} Login */
/** @type {Set<Login>} the ones that nobody ended yet */
const logins = new Set();

export const forgetLogins = ({ dir }, person) => { for (const login of logins) if (login.until < Date.now() || (login.dir === dir && login.person === person)) logins.delete(login); };
const pending = (dir, field, value) => value ? [...logins].find((login) => login.dir === dir && login[field] === value && login.until > Date.now()) : undefined;

/** What the person chose. The usual ones if they said nothing. */
function chosen(input) {
  const names = Object.keys(GIVES);
  const isSaid = names.some((name) => input[name] !== undefined);
  const gives = names.filter((name) => isSaid ? String(input[name]) === "true" : GIVES[name].usual);
  if (gives.includes("change") && !gives.includes("see")) gives.push("see"); // the same permission of Google has both
  if (!gives.length) throw new Fatal("choose something to give", 400);
  return gives;
}

/** POST /google/account */
export async function connect(input, who) {
  const { person, url, dir, owner } = who;
  const { id: client, redirect, missing } = await clientOf(who);
  if (missing.length) throw new Fatal(`${owner} has to finish the connection with Google first, in Plugins of the settings`, 409);
  const gives = chosen(input);
  const login = { id: newId(), state: newId(), verifier: newId() + newId(), person, dir, gives, redirect, until: Date.now() + LOGIN_MS };
  const query = new URLSearchParams({
    client_id: client, redirect_uri: redirect, response_type: "code", state: login.state,
    scope: ["openid", "email", ...gives.map((name) => GIVES[name].scope)].join(" "),
    access_type: "offline", prompt: "consent select_account", // without both, Google may not give the token that lasts
    code_challenge: new Bun.CryptoHasher("sha256").update(login.verifier).digest("base64url"), code_challenge_method: "S256",
  });
  forgetLogins(who, person);
  const { text: pass } = await who.call("pass/keep"); // whoever comes back from Google is nobody in guri
  logins.add(Object.assign(login, { pass, link: `${ASK}?${query}` }));
  const link = `${url}/google/login/${login.id}`;
  return { text: `Open this in your browser, in the next ${LOGIN_MS / 60_000} minutes. It is only for you, so do not send it to anybody: ${link}`, copy: link };
}

const page = (title, body, status = 200) => new Response(`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>
<style>:root { color-scheme: light dark } body { max-width: 34rem; margin: 20vh auto; padding: 0 1.5rem; font: 16px/1.5 system-ui }</style>
<h1>${title}</h1>
<p>${body}</p>
</html>
`, { status, headers: PAGE });
const nothing = () => page("Nothing changed", "You gave nothing new to guri. You can close this page.");

/** GET /google/login/:id. The address of Google is too long to copy from a terminal. */
export function login({ id }, { dir }) {
  const found = pending(dir, "id", id);
  return found ? new Response(null, { status: 302, headers: { location: found.link } }) : page("This link is over", "It was used already, or too much time passed. Ask for another one in the settings of guri.", 410);
}

/** It comes from Google itself and not from the browser, so there is no signature to check. */
const emailIn = (token) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).email;

async function finish({ person, gives: wanted, verifier, code, redirect, pass }, asker) {
  const who = { ...asker, call: (path, input) => asker.call(path, input, pass) };
  const { refresh_token: refresh, scope = "", id_token: token } = await askTokens(who, { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirect });
  const given = scope.split(" ");
  const gives = wanted.filter((name) => given.includes(GIVES[name].scope)); // in the page of Google each one can be left out
  try {
    const email = emailIn(token);
    const before = await read(who);
    const isSame = before?.email === email;
    if (!refresh || !gives.length) {
      if (isSame) await save(who, { ...before, refresh: undefined }); // what ends now in Google is all of that account
      throw new Fatal("nothing was given");
    }
    await save(who, { email, gives, place: isSame ? before.place : "private", refresh });
    if (before && !isSame) await revoke(before); // of the same account it would also end the new one
    return page("Done", `The agents that ${Bun.escapeHTML(person)} asks can use ${Bun.escapeHTML(email)} now, to ${gives.map((name) => GIVES[name].can).join(", ")}. Close this page and go back to guri.`);
  } catch (error) {
    await revoke({ refresh });
    if (!gives.length) return page("Nothing was given", "guri has no access to that account of Google. You can close this page.");
    throw error;
  }
}

/** GET /google/callback, where Google sends the person back, and again when they say that it is right. */
export async function callback({ state, code, sure }, who) {
  const found = sure ? pending(who.dir, "sure", sure) : pending(who.dir, "state", state);
  if (!found) return page("This link is over", "It was used already, or too much time passed. Ask for another one in the settings of guri.", 410);
  const person = Bun.escapeHTML(found.person);

  if (sure || !code) logins.delete(found);
  if (sure) return finish(found, who).catch((error) => page("It did not work", `${Bun.escapeHTML(error.message)}. Ask for another link in the settings of guri.`, 502));
  if (!code) return nothing();
  Object.assign(found, { code, sure: newId(), state: undefined });
  return page(`Is this guri of ${person} yours?`, `The agents that <strong>${person}</strong> asks will be able to use your account of Google, to ${found.gives.map((name) => GIVES[name].can).join(", ")}. If you are not ${person}, or you did not ask for this, close this page.</p>
<p><a href="/google/callback?sure=${found.sure}">Yes, I am ${person}</a>`);
}
