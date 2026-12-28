/**
 * Who wrote an email. The From is only text that anybody can write, so what counts is what the server of the mailbox says that it checked,
 * in the header Authentication-Results. An email can come with more of them, made by whoever sent it: only the one on top counts,
 * because each server writes over what it received, and only with the name of that server.
 */
import { headerOf, idsOf, split } from "./mime.js";

const ONCE = ["from", "to", "cc", "subject", "date", "message-id", "content-type", "content-transfer-encoding"]; // a signature covers only one, so another could have been added
const MAX_DELAY_MS = 2 * 24 * 60 * 60 * 1_000;
const ADDRESS = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

export const isAddress = (text) => text.length < 255 && ADDRESS.test(text);

/** The address of a From in lowercase, or nothing if it does not have exactly one that nobody can read in another way. */
export function addressOf(from = "") {
  const [, inside, alone] = from.match(/^(?:(?:"(?:[^"\\]|\\.)*"\s*|[^"<>@,;:()\\]*)<([^<>\s]+)>|([^<>\s]+))$/) ?? [];
  const address = (inside ?? alone ?? "").toLowerCase();
  return isAddress(address) ? address : undefined;
}

/**
 * The pieces of an Authentication-Results. The sender chooses part of what its comments and its quotes say, so the first are left out
 * and the second cannot have what separates one thing from another.
 * @returns {string[][]} the words of each one, or nothing if something does not end
 */
function piecesOf(value) {
  let text = "";
  let depth = 0;
  let quoted = false;

  for (let i = 0; i < value.length; i++) {
    const escaped = value[i] === "\\" && (quoted || depth > 0);
    const letter = escaped ? value[++i] : value[i];
    if (quoted) {
      if (letter === '"' && !escaped) quoted = false;
      else text += /[\w.@-]/.test(letter ?? "") ? letter : "?";
    } else if (letter === "(" && !escaped) depth++;
    else if (depth) {
      if (letter === ")" && !escaped && --depth === 0) text += " ";
    } else if (letter === '"') quoted = true;
    else text += letter;
  }
  return quoted || depth ? [] : text.toLowerCase().split(";").map((piece) => piece.trim().split(/\s+/));
}

/** Whether the server says that the email is of that domain: it passed DMARC, or has no DMARC and its signature is of the same domain. */
function isProven(value, domain, servers) {
  const [[server], ...results] = [...piecesOf(value), []];
  if (!servers.includes(server)) return false;
  const of = (method) => results.filter(([first = ""]) => first.split("=")[0].replace(/\/1$/, "") === method)
    .map(([first, ...rest]) => ({ result: first.split("=")[1], says: (name) => rest.filter((word) => word.startsWith(`${name}=`)).map((word) => word.slice(name.length + 1).split("@").at(-1)) }));
  const only = (found) => found.length > 0 && found.every((one) => one === domain);
  const dmarc = of("dmarc");

  if (dmarc.length && !dmarc.every(({ result }) => result === "none")) return dmarc.length === 1 && dmarc[0].result === "pass" && only(dmarc[0].says("header.from"));
  return of("dkim").some(({ result, says }) => result === "pass" && only([...says("header.d"), ...says("header.i")]));
}

/** Whether a program sent it, so answering could never end. */
function isAutomatic(headers, from) {
  const get = (name) => headerOf(headers, name)?.toLowerCase();
  return (get("auto-submitted") ?? "no").split(/[;\s]/)[0] !== "no"
    || /bulk|junk|list|auto/.test(get("precedence") ?? "")
    || headers.some(([name]) => /^(list-|x-autore(ply|spond))/.test(name))
    || get("return-path") === "<>"
    || Boolean(get("content-type")?.startsWith("multipart/report"))
    || /^(mailer-daemon|postmaster|no-?reply|do-?not-?reply)\b/.test(from);
}

/**
 * @param {string} raw its headers
 * @param {number} arrived when the mailbox got it
 * @param {{ address: string, authserv: string | string[] }} settings
 * @returns {{ from: string, id: string } | { refused: string }} who wrote it for sure, or why it is not known
 */
export function check(raw, arrived, { address, authserv }) {
  const { headers } = split(raw);
  const twice = ONCE.find((name) => headers.filter(([other]) => other === name).length > 1);
  const from = addressOf(headerOf(headers, "from"));
  const [id] = idsOf(headerOf(headers, "message-id"));
  const to = ["to", "cc"].map((name) => headerOf(headers, name) ?? "").join(",").toLowerCase().split(/[\s,;:<>"()]+/);

  if (/(^|[^\r])\n|\r(?!\n)|\0/.test(raw)) return { refused: "its lines can be read in two ways" }; // and the server could have checked another From
  if (twice) return { refused: `it has the header ${twice} twice` };
  if (!from) return { refused: "it is not from one address" };
  if (!isProven(headerOf(headers, "authentication-results") ?? "", from.split("@")[1], [authserv].flat().flatMap((one) => one.split(",")).map((name) => name.trim().toLowerCase()).filter(Boolean))) return { refused: "the server of the mailbox does not say, with the name in authserv, that it is from who it says" };
  if (isAutomatic(headers, from) || from === address) return { refused: "a program sent it" };
  // Whoever received a signed email of a person can send it again, as it is. So it counts only here, only once, and only for some time.
  if (!to.includes(address)) return { refused: "it was not sent to this address" };
  if (!id || !(Math.abs(arrived - Date.parse(headerOf(headers, "date") ?? "")) < MAX_DELAY_MS)) return { refused: "it has no id, or its date is not the one when it arrived" };
  return { from, id };
}
