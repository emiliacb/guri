/**
 * The other ways to log in: the page goes to another service in this same tab, and comes back with what it answered after the #, which no server sees.
 * That answer only counts here, where the login began: somebody could send it to log another person in as them.
 */
import { waysOf } from "/ui.js";

const KEY = "guri-login"; // of what is kept while the page is away

/** What GET /paths offers to who has not logged in. Without an answer there is only the password. */
export const askWays = (call) => call("GET /paths").then(({ paths }) => waysOf(paths), () => []);

/** @returns {Promise<any>} it never ends, because the page leaves. It throws if it cannot */
export async function goOut(call, path, input) {
  const { url, ticket } = await call(path, { ...input, at: location.origin });
  if (!/^https?:\/\//.test(url)) throw new Error("the gateway did not give an address to go to");
  sessionStorage.setItem(KEY, JSON.stringify({ path, ticket, page: location.hash.startsWith("#/") ? location.hash : "" }));
  addEventListener("pageshow", ({ persisted }) => { if (persisted) location.reload(); }); // the person went back, and the page still waits to leave
  location.assign(url);
  return new Promise(() => {});
}

/** @returns {{ path: string, finish: () => Promise<any> } | undefined} what ends the login that the page comes back from, if it does */
export function comeBack(call) {
  const answer = new URLSearchParams(location.hash.slice(1)).get("login");
  if (answer === null) return undefined;
  const { path, ticket, page = "" } = JSON.parse(sessionStorage.getItem(KEY) ?? "{}");
  sessionStorage.removeItem(KEY);
  history.replaceState(null, "", location.pathname + page);
  return path && { path, finish: () => call(path, { ticket, answer }) };
}
