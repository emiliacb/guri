/**
 * The addresses of guri: the one of its mailbox, and with a + the one of each channel, like guri+terminal@example.com.
 *
 * What goes after the + is the place, as the core takes it, in a form that can be turned back, so two places never have the same address:
 * a + between the levels, a dot for each space, and =xx for each byte in UTF-8 of all that is not a letter from a to z, a number, - or _.
 */
import { headerOf } from "./mime.js";

const ADDRESS = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const PLAIN = { "%": "%25", "+": "/", ".": "%20", "=": "%" };

export const isAddress = (text) => text.length < 255 && ADDRESS.test(text);

const halvesOf = (address) => [address.slice(0, address.lastIndexOf("@")), address.slice(address.lastIndexOf("@"))];

/** The address of a place, like terminal or terminal/new trip. */
export function addressFor(address, place) {
  const [name, domain] = halvesOf(address);
  const levels = place.normalize("NFC").toLowerCase().split("/").map((level) => level.replace(/[^a-z0-9_ -]/gu, (letter) => Buffer.from(letter).toString("hex").replace(/../g, "=$&")).replaceAll(" ", "."));
  return `${name}+${levels.join("+")}${domain}`;
}

/** What an address of guri has after its +, or nothing if it is another one. */
export function aliasOf(one, address) {
  const [name, domain] = halvesOf(address);
  const alias = one.startsWith(`${name}+`) && one.endsWith(domain) ? one.slice(name.length + 1, -domain.length) : "@";
  return alias.includes("@") ? undefined : alias;
}

function placeOf(alias) {
  try { return decodeURIComponent(alias.replace(/[%+.=]/g, (sign) => PLAIN[sign])); } catch { return undefined; } // it is not UTF-8
}

/**
 * Where an email goes, by its To and its Cc.
 * @param {[string, string][]} headers
 * @param {string} address the one of the mailbox
 * @returns {{ place?: string, refuse?: string } | undefined} nothing if it is not for guri, and no place if it is for the mailbox itself
 */
export function goalOf(headers, address) {
  const written = Buffer.from(["to", "cc"].map((name) => headerOf(headers, name) ?? "").join(","), "latin1").toString();
  const all = written.replace(/[A-Z]+/g, (letters) => letters.toLowerCase()).split(/[ \t\v\f,;:<>"()]+/); // only these: another letter in lowercase can become one of the address
  const places = [...new Set(all.flatMap((one) => aliasOf(one, address) ?? []).map(placeOf))];
  const [place] = places;

  if (!places.length) return all.includes(address) ? {} : undefined;
  if (places.length > 1) return { refuse: "Nobody got this message: it is for more than one channel. Write to the address of only one." };
  if (place === undefined || !isAddress(addressFor(address, place))) return { refuse: "Nobody got this message: what its address has after the + is not the name of a channel or an agent." };
  return { place };
}
