/** Where Google can send the browser back: only to https with a name that could be on the internet, or to the computer of the browser. */
import { isIP } from "node:net";
import { Fatal } from "guri";

export const CALLBACK = "/logins/google/callback";

const HERE = ["127.0.0.1", "localhost", "[::1]"];
const PRIVATE = ["corp", "home", "internal", "lan", "local", "localhost", "test"]; // the ends of names that only work in one network

function isTaken(site) {
  const { protocol, hostname } = new URL(site);
  const isPublic = hostname.includes(".") && !isIP(hostname.replace(/^\[|\]$/g, "")) && !PRIVATE.includes(hostname.split(".").at(-1));
  return HERE.includes(hostname) || (protocol === "https:" && isPublic);
}

/** The addresses of this guri that Google takes: the ones of the gateway, and the ones of a web on a server apart, which are in the settings. */
export const sitesOf = (origins = [], settings = {}) => [...new Set([...origins, ...[settings.url ?? []].flat().map((url) => new URL(url).origin)])].filter(isTaken);

/**
 * The one for a login. It is only one of the addresses in config.json, and what a request says chooses among them: a page is where it is, and a
 * terminal can use any that its browser reaches.
 */
export function siteFor({ at, port }, { guri, settings, address }) {
  const sites = sitesOf(guri.origins, settings);
  const far = sites.findLast((site) => site.startsWith("https:"));
  const isNear = ["this computer", "127.0.0.1", "::1"].includes(address);
  const site = port === undefined ? sites.find((one) => one === at) : far ?? (isNear ? sites[0] : undefined);
  const instead = sites.length ? `Open guri at ${sites.join(" or ")} to use Google` : 'Whoever opened this guri has to write one in "server.url" of config.json, like "https://guri.example.com"';
  if (!site) throw new Fatal(`Google only comes back to an address with https and a name, or to the computer of the gateway. ${instead}`, 409);
  return site;
}
