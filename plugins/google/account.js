/**
 * The account of Google that a person connected, and what they gave of it. It is kept whole as one secret of that person, also what they chose: in a
 * file, a bot could give itself more with bash. What lets in for an hour is only in memory.
 */
import { Fatal } from "guri";
import { clientOf } from "./client.js";

const NAME = "google/account";
const TOKEN = "https://oauth2.googleapis.com/token";
const REVOKE = "https://oauth2.googleapis.com/revoke";
const REQUEST_MS = 30_000;
const SPARE_MS = 60_000; // before a token ends

/** @typedef {{ email: string, gives: string[], place: string, refresh?: string }} Account `refresh` is the token that gives the others. Without it, Google ended the access */

/** @returns {Promise<Account | undefined>} */
export async function read({ call }, person) {
  const secret = await call("secret/read", { name: NAME }, { person });
  try {
    const account = JSON.parse(secret);
    return Array.isArray(account.gives) ? account : undefined;
  } catch { return undefined; } // there is none, or its person wrote something there
}

/** @param {Account | null} account null to forget it */
export async function save({ call }, person, account) {
  await call("secret/save", { name: NAME, secret: account && JSON.stringify(account) }, { person });
  await call("view/refresh", { path: "GET /settings" });
}

/** Asks Google for tokens. No error has any of what was sent. */
export async function askTokens(who, grant) {
  const { id, secret, missing } = await clientOf(who);
  if (missing.length) throw new Fatal(`${who.owner} has to finish the connection with Google, in Plugins of the settings`, 409);
  const response = await fetch(TOKEN, { method: "POST", redirect: "error", signal: AbortSignal.timeout(REQUEST_MS), body: new URLSearchParams({ client_id: id, client_secret: secret, ...grant }) }).catch(() => { throw new Error("Google does not answer"); });
  const answer = await response.json().catch(() => undefined) ?? {};
  if (response.ok) return answer;
  const isClient = ["invalid_client", "deleted_client"].includes(answer.error);
  throw Object.assign(new Fatal(isClient ? `Google does not know this guri: ${who.owner} has to look at the client ID and the client secret, in Plugins of the settings` : "Google did not give the access"), { code: answer.error });
}

/** Ends in Google all that the account gave to this guri. @returns {Promise<boolean>} whether it is over there */
export async function revoke({ refresh }) {
  if (!refresh) return true;
  passes.delete(refresh);
  const response = await fetch(REVOKE, { method: "POST", redirect: "error", signal: AbortSignal.timeout(REQUEST_MS), body: new URLSearchParams({ token: refresh }) }).catch(() => undefined);
  return response?.status === 200 || response?.status === 400; // 400: it was over already
}

/** @type {Map<string, { until: number, token: Promise<string> }>} what lets in for a while, by the token that gives it */
const passes = new Map();

/**
 * What lets guri in now. Two requests at once ask Google only once.
 * @param {Account} account
 * @param {string} [refused] one that Google did not take, although its time was not over
 */
export async function passFor(who, person, account, refused) {
  const { refresh } = account;
  const known = passes.get(refresh);
  if (known && known.until > Date.now() && await known.token !== refused) return known.token;
  const pass = { until: Infinity };
  passes.set(refresh, pass);
  pass.token = ask();
  return pass.token;

  async function ask() {
    try {
      const { access_token: token, expires_in: seconds } = await askTokens(who, { grant_type: "refresh_token", refresh_token: refresh });
      pass.until = Date.now() + seconds * 1_000 - SPARE_MS;
      return token;
    } catch (error) {
      if (passes.get(refresh) === pass) passes.delete(refresh);
      if (!["invalid_grant", "unauthorized_client"].includes(error.code)) throw error;
      const now = await read(who, person);
      if (now?.refresh === refresh) await save(who, person, { ...now, refresh: undefined }); // it can have been connected again in the meantime
      throw new Fatal(`Google ended the access to the account of ${person}. They connect it again in Accounts of the settings`);
    }
  }
}
