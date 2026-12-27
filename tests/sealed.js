/** Sealed databases for the tests, with made-up people and channels. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Db } from "../src/db.js";
import { newKey, placeOf } from "../src/sealed.js";
import { newFolder } from "./folders.js";

const FILES = ["chat.db", "chat.db-wal", "chat.db-shm"];
export const PEOPLE = ["emilia", "ana", "bruno"];
export const KEY = newKey();

/** Those people, and a bot that reads everywhere except in the channels of `only`, which have their people. */
export function settle(db, dir, only) {
  for (const name of PEOPLE) db.sql("INSERT OR IGNORE INTO agents (name, password) VALUES (?, 'a hash')", name);
  db.sql("INSERT OR IGNORE INTO agents (name, model) VALUES ('guri', 'a-model')");
  const above = (path) => Object.keys(only).find((one) => `${path}/`.startsWith(`${one}/`));
  return Object.assign(db, { dir, byItself: (path) => !above(path), isIn: (name, path) => Boolean(only[above(path)]?.includes(name)) });
}

/** What the owner does to take the access of somebody away. */
export function out(db, name) {
  db.sql("UPDATE agents SET password = NULL WHERE name = ?", name);
  db.locks.out(name);
}

/** A sealed database: a new one, or the one of a folder, opened again. */
export function create(dir, only = {}) {
  const folder = dir ?? newFolder();
  const db = new Db(folder, dir && KEY);
  if (!dir) db.seal(KEY);
  return settle(db, folder, only);
}

export function close(db) {
  db.db.close();
  db.lock.close();
}

/** Every byte of the database as somebody finds it in the folder. */
export const outside = (dir) => FILES.filter((name) => existsSync(join(dir, name))).map((name) => readFileSync(join(dir, name)).toString("latin1")).join("");
export const say = (db, path, text, author = "emilia", more = {}) => db.save({ channel: db.channelId(path), author, content: { text, ...more } });
/** A message as it is in a file, and where: what somebody who has a key tries to open. */
export function kept(raw, id) {
  const { content, ...row } = raw.query("SELECT m.id, m.channel, m.at, a.id AS writer, json(m.content) AS content FROM messages m JOIN agents a ON a.name = m.author WHERE m.id = ?").get(id);
  return { place: placeOf(row), stored: JSON.parse(content) };
}
export const textsOf = (rows) => rows.map(({ content }) => content.text);
export const keptOf = (db, path) => db.sql("SELECT key FROM channels WHERE path = ?", path)[0].key;
