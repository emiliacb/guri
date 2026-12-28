/** A database that is sealed, and the way back, with nothing lost in any of them. */
import { Database } from "bun:sqlite";
import { expect, test, spyOn } from "bun:test";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Db } from "../../src/db.js";
import SCHEMA from "../../src/schema.sql" with { type: "text" };
import { convert, revert } from "../../src/locks.js";
import { keyOf, newSalt } from "../../src/vault.js";
import { newFolder } from "../folders.js";
import { KEY, PEOPLE, close, create, kept, keptOf, outside, say, settle, textsOf } from "../sealed.js";

const FILES = ["chat.db", "chat.db-wal", "chat.db-shm"];
/** The tables as they are today, without what a sealed database adds. */
const TODAY = SCHEMA.replace(/,\n( {2}--.*\n)+ {2}key TEXT,\n( {2}--.*\n)+ {2}keys TEXT NOT NULL DEFAULT '\{\}'\n/, "\n").replace(/,\n( {2}--.*\n)+ {2}key TEXT\n/, "\n");
const passes = Object.fromEntries(await Promise.all(PEOPLE.map(async (name) => [name, await keyOf(`the password of ${name}`, newSalt())])));

test("a database of today is sealed after a copy of it, and the copy puts it back", () => {
  const dir = newFolder();
  const today = new Database(join(dir, "chat.db"), { create: true });
  today.exec(TODAY);
  expect(today.query("SELECT name FROM pragma_table_info('agents') UNION ALL SELECT name FROM pragma_table_info('channels')").all().filter(({ name }) => /^keys?$/.test(name))).toEqual([]);
  today.close();
  const db = settle(new Db(dir), dir, { "ana/bruno": ["ana", "bruno"] });
  const said = [["terminal", "@guri where is the compass", "emilia"], ["terminal", "in the drawer", "guri"], ["ana/bruno", "a note about the anchor", "ana"], ["wiki/boats", "# Boats\nThe sloop has one mast", "emilia"]];
  for (const [path, text, author] of said) say(db, path, text, author);
  db.save({ channel: db.channelId("terminal"), author: "guri", content: { blocks: [{ type: "text", text: "thinking of the rudder" }] } });
  db.amend(db.find("m.id = 4")[0], "ana", { text: "# Boats\nThe ketch has two masts" });
  db.sql("UPDATE messages SET content = json(content) WHERE id = 1");
  const before = db.find("TRUE");
  const versions = db.versions(before[3]);
  const words = ["compass", "drawer", "anchor", "sloop", "ketch", "rudder"];
  for (const word of words) expect(outside(dir)).toContain(word);

  const copy = join(dir, "chat.before.db");
  expect(() => convert(db, KEY, copy, () => { throw new Error("it stopped in the middle"); })).toThrow("in the middle");
  expect([db.sealed, db.find("TRUE")]).toEqual([false, before]);
  expect(existsSync(copy)).toBe(false);
  writeFileSync(copy, "from another time");
  expect(() => convert(db, KEY, copy)).toThrow("there is a copy from another time");
  expect(readFileSync(copy, "utf8")).toBe("from another time");
  renameSync(copy, join(dir, "another time.db"));
  const exec = db.db.exec.bind(db.db);
  db.db.exec = (query) => { if (query.includes("VACUUM")) throw new Error("the disk is full"); return exec(query); };
  const warned = spyOn(console, "error").mockImplementation(() => {});
  convert(db, KEY, copy);
  expect(warned.mock.calls.flat().join()).toContain("can still have some old text: the disk is full");
  warned.mockRestore();
  db.db.exec = exec;
  db.db.exec("PRAGMA wal_checkpoint(TRUNCATE); VACUUM; PRAGMA wal_checkpoint(TRUNCATE);");
  expect(() => convert(db, KEY, copy)).toThrow("encrypted already");
  for (const word of words) expect(outside(dir)).not.toContain(word);
  for (const word of words) expect(readFileSync(copy).toString("latin1")).toContain(word);
  expect(db.find("TRUE")).toEqual(before);
  expect(db.versions(db.find("m.id = 4")[0])).toEqual(versions);
  expect(keptOf(db, "ana/bruno")).toContain(".");
  db.locks.unlock("ana", passes.ana);
  expect(keptOf(db, "ana/bruno")).not.toContain(".");
  close(db);

  const again = create(dir, { "ana/bruno": ["ana", "bruno"] });
  expect(textsOf(again.find("TRUE"))).toEqual(textsOf(before).map((text, i) => i === 2 ? "" : text));
  close(again);
  for (const name of FILES) if (existsSync(join(dir, name))) renameSync(join(dir, name), join(dir, `sealed-${name}`));
  renameSync(copy, join(dir, "chat.db"));
  const back = new Db(dir);
  expect([back.sealed, back.find("TRUE")]).toEqual([false, before]);
  close(back);
});

test("the way back leaves everything as it was, or changes nothing while a channel is closed", () => {
  const dir = newFolder();
  const only = { "ana/bruno": ["ana", "bruno"] };
  const db = settle(new Db(dir), dir, only);
  say(db, "terminal", "where is the compass");
  const { id } = say(db, "ana/bruno", "a note about the anchor", "ana");
  db.amend(db.find("m.id = ?", id)[0], "ana", { text: "a note about the rudder" });
  const plans = db.channelId("terminal/plans");
  db.startGoal(plans, "find the walruses");
  db.editRow("channels", plans, { goal: "find the narwhals", description: "by the fjord" }, "ana");
  const all = (from) => [from.find("TRUE"), from.versions(from.find("m.id = ?", id)[0]), from.channelRows(), from.logOf("channels", plans), from.sql("SELECT json(content) AS content, json(log) AS log FROM messages ORDER BY id")];
  const before = all(db);
  expect(() => revert(db)).toThrow("not encrypted");
  convert(db, KEY, join(dir, "chat.before.db"), () => db.locks.unlock("ana", passes.ana));
  say(db, "ana/bruno", "after it", "ana");
  close(db);

  const again = create(dir, only);
  expect(() => revert(again)).toThrow("some channels are closed: #ana/bruno.");
  expect([again.sealed, outside(dir).includes("compass")]).toEqual([true, false]);
  again.locks.unlock("ana", passes.ana);
  const { sealed } = kept(again.db, id).stored;
  const put = (value) => again.sql("UPDATE messages SET content = jsonb_set(content, '$.sealed', ?) WHERE id = ?", value, id);
  put("a.b.c");
  expect(() => revert(again)).toThrow("something in #ana/bruno does not open");
  expect(again.find("m.channel = ?", again.channelId("terminal"))[0].content.text).toBe("where is the compass");
  put(sealed);
  revert(again);
  const last = again.find("TRUE").at(-1);
  expect(last.content.text).toBe("after it");
  again.sql("DELETE FROM messages WHERE id = ?", last.id);
  expect(all(again)).toEqual(before);
  expect(again.sql("SELECT 1 FROM agents WHERE key IS NOT NULL OR keys <> '{}' UNION ALL SELECT 1 FROM channels WHERE key IS NOT NULL")).toEqual([]);
  close(again);

  expect(() => new Db(dir, KEY)).toThrow("If you turned the encryption off");
  const clear = settle(new Db(dir), dir, only);
  expect(all(clear)).toEqual(before);
  convert(clear, KEY, join(dir, "chat.second.db"));
  expect([clear.sealed, clear.find("TRUE")]).toEqual([true, before[0]]);
  close(clear);
});
