/**
 * What a message keeps sealed, and how a key is given to a person. Only known pieces, all of node:crypto: the AES-256-GCM of vault.js,
 * X25519 with HKDF-SHA256, and the scrypt that makes a key from a password, also there.
 *
 * A message is sealed whole, with the key of its channel. Next to it stays a copy for the queries: what says how it is used as it is,
 * and a * in the place of the rest. Of the copy only `by` is read, which changes with the user name of its person: {"text": "*", "sent": true, "asked": 7, "sealed": "..."}.
 */
import { createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from "node:crypto";
import { seal, unseal } from "./vault.js";

/** The fields that the queries look inside: who stopped a bot, where a bridge brought it from, and on which host it works. */
const CLEAR = ["by", "via", "host"];
/** A number, and a yes or no, say how a message is used and nothing of what was said: the id of another one, a mark. */
const isClear = (field, value) => CLEAR.includes(field) || ["number", "boolean"].includes(typeof value) || value === "";
const HIDDEN = "*";
const BLOCK = 64; // the sizes that can be told apart from outside

export const newKey = () => randomBytes(32);
/**
 * Where something of a message is kept: its content, or what it had before the change of that time. What is moved to another message
 * does not open there, and neither does one that is given another author or another date.
 * @param {{ channel: number, id: number, writer: number, at: number }} row `writer` is the id of its author
 */
export const placeOf = ({ channel, id, writer, at }, when) => `message ${channel} ${id} ${writer} ${at}${when ? ` ${when}` : ""}`;

function sealJson(key, place, value) {
  const text = JSON.stringify(value);
  const size = Buffer.byteLength(text);
  return seal(key, place, text + " ".repeat(Math.ceil(size / BLOCK) * BLOCK - size));
}

/** What a channel has that is sealed. Its path, its status and its dates are in clear. */
export const WORDS = ["goal", "description"];
const wordsAt = (id, field, when) => `channel ${id} ${field}${when ? ` ${when}` : ""}`;
/** What a person reads in the place of what is not open. */
export const CLOSED = "Closed until one of its people logs in with their password";

/**
 * Seals the words of a channel, or the ones that it had before the change of `when`. The other fields stay as they are.
 * @param {Buffer} key of the channel
 * @param {number} id
 * @param {Record<string, any>} fields
 */
export const hideWords = (key, id, fields, when) => Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, WORDS.includes(field) && value ? sealJson(key, wordsAt(id, field, when), value) : value]));
/** It throws if one of them was not sealed there with that key. */
export const showWords = (key, id, fields, when) => Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, WORDS.includes(field) && value ? JSON.parse(unseal(key, wordsAt(id, field, when), value)) : value]));

/**
 * @param {Buffer} key of the channel
 * @param {string} place
 * @param {Record<string, any>} content
 */
export function hide(key, place, content) {
  const copy = Object.entries(content).filter(([, value]) => value !== undefined).map(([field, value]) => [field, isClear(field, value) ? value : HIDDEN]);
  return { ...Object.fromEntries(copy), sealed: sealJson(key, place, content) };
}

/** It throws if the key or the place is another one, and if there is nothing sealed: what was put there in clear is of nobody. */
export function show(key, place, { sealed, by }) {
  if (!sealed) throw new Error("this message is not sealed");
  return { ...JSON.parse(unseal(key, place, sealed)), ...(by !== undefined && { by }) };
}

/** What can be read of a content without its key, with an empty text if it had one. Nothing proves it. */
export const closed = ({ sealed: _, ...copy }) => ({ ...Object.fromEntries(Object.entries(copy).filter(([field, value]) => isClear(field, value))), ...(copy.text && { text: "" }), closed: true });

/** What only who has a key can say of something: an HMAC-SHA256. */
export const stampOf = (key, what) => new Bun.CryptoHasher("sha256", key).update(what).digest("base64");

/** @returns {{ pub: string, priv: string }} a pair of X25519, each key in base64 */
export function newPair() {
  const { publicKey, privateKey } = generateKeyPairSync("x25519");
  return { pub: publicKey.export({ type: "spki", format: "der" }).toString("base64"), priv: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64") };
}

const publicOf = (pub) => createPublicKey({ key: Buffer.from(pub, "base64"), type: "spki", format: "der" });
const privateOf = (priv) => createPrivateKey({ key: Buffer.from(priv, "base64"), type: "pkcs8", format: "der" });
/** The public key that goes with a private one. */
export const pubOf = (priv) => createPublicKey(privateOf(priv)).export({ type: "spki", format: "der" }).toString("base64");
/** Both public keys go in, so what was sealed for one person does not open as if it were for another. */
const shared = (privateKey, publicKey, once, pub) => Buffer.from(hkdfSync("sha256", diffieHellman({ privateKey, publicKey }), Buffer.from(once + pub), "guri: a key for a person", 32));

/** Seals for whoever has the private key of `pub`, with a pair that is used this once. Nobody needs their password for it. */
export function sealTo(pub, place, secret) {
  const once = newPair();
  return `${once.pub}.${seal(shared(privateOf(once.priv), publicOf(pub), once.pub, pub), place, secret)}`;
}

export function openWith(priv, place, sealed) {
  const [once, ...rest] = sealed.split(".");
  return unseal(shared(privateOf(priv), publicOf(once), once, pubOf(priv)), place, rest.join("."));
}

/** What a person keeps outside to open their keys without the password: 160 random bits, as ten groups of four. */
export const newCode = () => randomBytes(20).toString("hex").match(/.{4}/g).join("-");
/** It is long and random, so it needs no slow hash. */
export const codeKey = (code) => Buffer.from(hkdfSync("sha256", Buffer.from(code.replace(/[^0-9a-f]/gi, "").toLowerCase(), "hex"), Buffer.alloc(0), "guri: a recovery code", 32));
