/** A chat.db of an older guri, which this one does not open. */
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { copyFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Db } from "../../src/db.js";
import { newFolder } from "../folders.js";

test("an old chat.db says that it has to be converted, and stays as it was, also with nobody in it", () => {
  for (const people of ["", "INSERT INTO agents (name) VALUES ('emilia')"]) {
    const [from, dir] = [newFolder(), newFolder()];
    const old = new Database(join(from, "chat.db"));
    old.exec(`PRAGMA journal_mode = WAL; CREATE TABLE agents (id INTEGER PRIMARY KEY, name TEXT, model TEXT, channels TEXT NOT NULL DEFAULT '[]'); ${people}`);
    const files = ["chat.db", "chat.db-wal"]; // as a guri that was cut leaves them
    for (const name of files) copyFileSync(join(from, name), join(dir, name));
    old.close();
    const read = () => files.map((name) => readFileSync(join(dir, name)).toString("hex"));
    const before = read();
    for (let i = 0; i < 2; i++) expect(() => new Db(dir)).toThrow("from an older guri, and has to be converted");
    expect(read()).toEqual(before);

    const whole = join(newFolder(), "chat.db"); // as one that closed well leaves it, alone
    copyFileSync(join(from, "chat.db"), whole);
    const bytes = readFileSync(whole);
    expect(() => new Db(dirname(whole))).toThrow("from an older guri");
    expect(readFileSync(whole).equals(bytes)).toBe(true);
  }
});
