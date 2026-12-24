/**
 * Keeps the accounts that people connect. Each one is encrypted with a key made of the password and the salt of its person, and that key
 * is never saved: with the database alone nobody can read them, and guri can only do it after that person logs in.
 */
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from "node:crypto";

const COST = { N: 2 ** 16, r: 8, p: 1, maxmem: 2 ** 27 };

export const newSalt = () => randomBytes(16).toString("base64");

/** @returns {Promise<Buffer>} */
export const keyOf = (password, salt) => new Promise((done, fail) => {
  scrypt(password, Buffer.from(salt, "base64"), 32, COST, (error, key) => error ? fail(error) : done(key));
});

/** `owner` is whose it is: a secret that is moved to the row of another person cannot be opened there. */
export function seal(key, owner, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(owner));
  const data = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64")).join(".");
}

/** It throws if the key or the owner is another one. */
export function unseal(key, owner, sealed) {
  const [iv, tag, data] = sealed.split(".").map((part) => Buffer.from(part, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(owner)).setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}
