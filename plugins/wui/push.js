/**
 * How the gateway tells a browser that is closed: Web Push. What it says goes encrypted for that browser (RFC 8291), so its push service
 * only sees that there is something, and signed with the key of this gateway (RFC 8292), which is in push.json.
 */
import { createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Fatal, readJson, writeWhole } from "guri";
import { noticeOf } from "./notice.js";

/** The ones of Chrome, of the Chrome that is not stable, of Firefox, of Safari and of Edge. A browser says the address, so without this list anybody could make the gateway call inside its network. */
const SERVICES = /^(fcm\.googleapis\.com|jmt17\.google\.com|updates\.push\.services\.mozilla\.com|.+\.push\.apple\.com|.+\.notify\.windows\.com)$/;
const CONTACT = "https://github.com/emiliacb/guri"; // the services ask for one, and Apple refuses one of this computer
const REQUEST_MS = 30_000;
const TTL_S = 24 * 3600; // how long the service keeps it for a phone that is off
const SIGNED_S = 12 * 3600;
const MAX_BYTES = 3_000; // a service takes 4096, with what the encryption adds

const encoded = (data) => Buffer.from(data).toString("base64url");
const decoded = (text) => Buffer.from(text, "base64url");

function ownKey(dir) {
  const path = join(dir, "push.json");
  if (!existsSync(path)) writeWhole(path, JSON.stringify(generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" })), 0o600);
  return readJson(path);
}
const publicOf = ({ x, y }) => encoded(Buffer.concat([Buffer.from([4]), decoded(x), decoded(y)]));

function newPair() {
  const pair = createECDH("prime256v1");
  pair.generateKeys();
  return pair;
}

/** @param {{ p256dh: string, auth: string }} keys of the browser */
export function encrypt(text, { p256dh, auth }, salt = randomBytes(16), mine = newPair()) {
  const theirs = decoded(p256dh);
  const own = mine.getPublicKey();
  const derive = (secret, salt, info, length) => Buffer.from(hkdfSync("sha256", secret, salt, info, length));
  const secret = derive(mine.computeSecret(theirs), decoded(auth), Buffer.concat([Buffer.from("WebPush: info\0"), theirs, own]), 32);
  const cipher = createCipheriv("aes-128-gcm", derive(secret, salt, "Content-Encoding: aes128gcm\0", 16), derive(secret, salt, "Content-Encoding: nonce\0", 12));
  return Buffer.concat([salt, Buffer.from([0, 0, 16, 0, own.length]), own, cipher.update(`${text}\x02`), cipher.final(), cipher.getAuthTag()]); // 4096 is the size of its only record, and the 2 says that it is the last
}

/** What says to the service that it is this gateway. */
function signedFor(origin, key) {
  const claims = [{ typ: "JWT", alg: "ES256" }, { aud: origin, exp: Math.floor(Date.now() / 1_000) + SIGNED_S, sub: CONTACT }].map((one) => encoded(JSON.stringify(one))).join(".");
  return `vapid t=${claims}.${encoded(sign("sha256", Buffer.from(claims), { key: createPrivateKey({ key, format: "jwk" }), dsaEncoding: "ieee-p1363" }))}, k=${publicOf(key)}`;
}

/** wui/ui/key */
export const key = (_, { dir }) => ({ key: publicOf(ownKey(dir)) });

/**
 * wui/ui/tell. Nothing that it throws has the address, which is enough to write there.
 * @param {{ to: { endpoint: string, keys: { p256dh: string, auth: string } }, title?: string, name?: string, channel?: number, message?: number }} what without a title it only says if it could
 * @returns {Promise<{ gone?: boolean }>} `gone` if nothing can arrive there anymore
 */
export async function tell({ to, title, name = "", ...about }, { dir, signal }) {
  const url = URL.parse(to?.endpoint);
  if (url?.protocol !== "https:" || url.port || url.username || url.password || !SERVICES.test(url.hostname)) return { gone: true };
  const textOf = (name) => JSON.stringify({ title, ...noticeOf({ ...about, name }) });
  const text = textOf(name);
  let body;
  try { body = encrypt(Buffer.byteLength(text) > MAX_BYTES ? textOf("") : text, to.keys); } catch { return { gone: true }; } // its keys are not good
  if (!title) return {};

  const headers = { authorization: signedFor(url.origin, ownKey(dir)), "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: String(TTL_S), urgency: "high" };
  const { ok, status } = await fetch(url.href, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_MS)]) })
    .catch(() => { throw new Error("its push service does not answer"); });
  if (status === 404 || status === 410) return { gone: true };
  if (!ok) throw new (status === 429 || status >= 500 ? Error : Fatal)(`its push service answered ${status}`);
  return {};
}
