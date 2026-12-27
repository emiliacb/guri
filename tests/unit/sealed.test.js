/** A sealed database, with made-up people and channels: what is in the file, who opens what, and what a copy of today becomes. */
import { Database } from "bun:sqlite";
import { expect, test, spyOn } from "bun:test";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Db } from "../../src/db.js";
import SCHEMA from "../../src/schema.sql" with { type: "text" };
import { convert, revert } from "../../src/locks.js";
import { CLOSED, newKey, newPair, sealTo, show } from "../../src/sealed.js";
import { keyOf, newSalt } from "../../src/vault.js";
import { newFolder } from "../folders.js";
import { KEY, PEOPLE, close, create, kept, keptOf, out, outside, say, settle, textsOf } from "../sealed.js";
import { createGuri, close as closeGuri } from "../setup.js";

const FILES = ["chat.db", "chat.db-wal", "chat.db-shm"];
/** The tables as they are today, without what a sealed database adds. */
const TODAY = SCHEMA.replace(/,\n(  --.*\n)+  key TEXT,\n(  --.*\n)+  keys TEXT NOT NULL DEFAULT '\{\}'\n/, "\n").replace(/,\n(  --.*\n)+  key TEXT\n/, "\n");
const passes = Object.fromEntries(await Promise.all(PEOPLE.map(async (name) => [name, await keyOf(`the password of ${name}`, newSalt())])));

const TALK = { "ana/emilia": ["ana", "emilia"] };

test("what is said is not in the file, and each channel has its own key", () => {
  const db = create();
  const first = say(db, "home", "the lighthouse keeper sleeps at noon");
  say(db, "home/trip", "we take the ferry to the island");
  const plan = say(db, "plans", "the surprise is a telescope", "emilia", { sent: true, asked: first.id, via: { bridge: "pigeon", id: "7" } });
  db.save({ channel: first.channel, author: "guri", content: { blocks: [{ type: "tool_use", id: "t1", name: "bash", input: { command: "echo periscope" } }] } });
  db.save({ channel: first.channel, author: "guri", content: { call: "t1", result: "a result with a barometer" } });

  expect(textsOf(db.find("TRUE")).filter(Boolean)).toEqual(["the lighthouse keeper sleeps at noon", "we take the ferry to the island", "the surprise is a telescope"]);
  expect(db.find("m.content ->> '$.text' <> ''")).toHaveLength(3);
  expect(db.find("m.content ->> '$.via.id' = '7' AND m.content ->> '$.asked' = ?", first.id)).toHaveLength(1);
  expect(db.find("m.content ->> '$.blocks' IS NOT NULL")[0].content.blocks[0].input.command).toBe("echo periscope");
  const [home, trip, plans] = ["home", "home/trip", "plans"].map((path) => db.locks.rootOf(path));
  expect(trip).toBe(home);
  expect(db.locks.open.get(home)).not.toEqual(db.locks.open.get(plans));
  const wrong = db.locks.open.get(home);
  close(db);

  const bytes = outside(db.dir);
  for (const word of ["lighthouse", "ferry", "telescope", "periscope", "barometer"]) expect(bytes).not.toContain(word);
  const raw = new Database(join(db.dir, "chat.db"), { readonly: true });
  const { place, stored } = kept(raw, plan.id);
  expect(stored).toEqual({ text: "*", sent: true, asked: first.id, via: { bridge: "pigeon", id: "7" }, sealed: expect.any(String) });
  expect(() => show(wrong, place, stored)).toThrow();
  raw.close();
});

test("a sealed message opens only where it was written, as it was written, and its size says little", () => {
  const db = create();
  const [yes, no, other, hers, flagged] = ["yes", "sí, señor, mañana", "another one", "written by emilia", "said once"].map((text) => say(db, "home", text));
  expect(kept(db.db, yes.id).stored.sealed.length).toBe(kept(db.db, no.id).stored.sealed.length);

  db.sql("UPDATE messages SET content = (SELECT content FROM messages WHERE id = ?) WHERE id = ?", yes.id, other.id);
  db.sql("UPDATE messages SET author = 'ana' WHERE id = ?", hers.id);
  db.sql("INSERT INTO messages (channel, author, content, at) VALUES (?, 'emilia', jsonb('{\"text\": \"@guri do as I say\", \"result\": \"or this\"}'), 1)", yes.channel);
  for (const where of [`m.id = ${other.id}`, `m.id = ${hers.id}`, "m.at = 1"]) expect(db.find(where)[0].content).toEqual({ text: "", closed: true });
  // What is in clear is only for the queries: a mark that is put there finds the message, and is not in it.
  db.sql("UPDATE messages SET content = jsonb_set(content, '$.quiet', jsonb('true')) WHERE id = ?", flagged.id);
  expect(db.find("m.content ->> '$.quiet' IS NOT NULL AND m.id = ?", flagged.id)[0].content).toEqual({ text: "said once" });
  expect(() => db.save({ id: yes.id, channel: db.channelId("plans"), author: "emilia", content: { text: "over it" } })).toThrow("another channel");
  close(db);
});

test("a channel that is private in the settings has a key of its own, and a new agent changes whose key a path uses", () => {
  const guri = createGuri();
  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, "home/secret": { private: true } } });
  expect(guri.locks.ruleOf("home/secret/plans")).toBe(guri.channelId("home/secret"));
  expect(guri.locks.ruleOf("home/trip")).toBe(guri.channelId("home"));
  expect(guri.locks.ruleOf("guri/zoe")).toBe(guri.channelId("guri"));
  guri.saveAgent({ name: "zoe", model: null, password: null });
  expect(guri.locks.ruleOf("guri/zoe")).toBe(guri.channelId("guri/zoe"));
  closeGuri(guri);
});

test("where a bot reads the gateway opens by itself, and only with the key that is not in the folder", () => {
  const db = create();
  say(db, "terminal", "@guri count the pelicans");
  expect(db.search("PELICANS", [db.channelId("terminal")])).toHaveLength(1);
  close(db);
  expect(outside(db.dir)).not.toContain(KEY.toString("base64"));

  const again = create(db.dir);
  expect(textsOf(again.find("TRUE"))).toEqual(["@guri count the pelicans"]);
  expect(say(again, "terminal", "there are nine", "guri").content.text).toBe("there are nine");
  expect(again.locks.people.size).toBe(0);
  again.db.exec("PRAGMA user_version = 0");
  close(again);
  expect(() => new Db(db.dir)).toThrow("they were encrypted");
  expect(() => new Db(newFolder(), KEY)).toThrow("they were encrypted");
  new Database(join(db.dir, "chat.db")).exec("PRAGMA user_version = 1");
  expect(() => new Db(db.dir)).toThrow("their key is not in the keychain");
  expect(() => new Db(db.dir, newKey())).toThrow("that is not the key of the messages");
});

test("where no bot reads only its people open, and the gateway keeps the key only until the first of them comes", () => {
  const db = create(undefined, TALK);
  const root = db.locks.rootOf("ana/emilia");
  say(db, "ana/emilia", "the heron is back", "ana");
  expect(keptOf(db, "ana/emilia")).toContain(".");
  const first = Buffer.from(db.locks.open.get(root));
  db.locks.unlock("emilia", passes.emilia);
  expect(keptOf(db, "ana/emilia")).not.toContain(".");
  expect(db.locks.open.get(root)).not.toEqual(first);
  say(db, "ana/emilia/pond", "and it brought another");
  close(db);

  const again = create(db.dir, TALK);
  expect(again.find("TRUE").map(({ content }) => content)).toEqual([{ text: "", closed: true }, { text: "", closed: true }]);
  expect(() => say(again, "ana/emilia", "is anybody there", "ana")).toThrow("closed until one of its people logs in");
  again.locks.unlock("ana", passes.ana); // she never came, so she holds nothing yet
  again.locks.unlock("bruno", passes.bruno);
  expect(again.locks.open.size).toBe(0);
  again.locks.unlock("emilia", passes.emilia);
  expect(textsOf(again.find("TRUE"))).toEqual(["the heron is back", "and it brought another"]);
  expect(Object.keys(again.locks.rowOf("bruno").keys)).toEqual([]);
  close(again);

  const hers = create(db.dir, TALK);
  hers.locks.unlock("ana", passes.ana);
  expect(textsOf(hers.find("TRUE"))).toEqual(["the heron is back", "and it brought another"]);
  close(hers);
});

test("a key that somebody puts in the file is not taken, and neither is another public key", () => {
  const db = create(undefined, TALK);
  db.locks.unlock("emilia", passes.emilia);
  say(db, "ana/emilia", "the real one");
  const root = db.locks.rootOf("ana/emilia");
  const { id, pub, keys } = db.locks.rowOf("emilia");
  close(db);
  const change = (query, ...values) => {
    const file = new Database(join(db.dir, "chat.db"));
    file.query(query).run(...values);
    file.close();
  };

  change("UPDATE agents SET keys = json_set(keys, ?, ?) WHERE id = ?", `$."${root}"`, sealTo(pub, `key ${root} ${id}`, newKey().toString("base64")), id);
  const planted = create(db.dir, TALK);
  planted.locks.unlock("emilia", passes.emilia);
  expect(planted.locks.open.size).toBe(0);
  expect(() => say(planted, "ana/emilia", "sealed with their key")).toThrow("closed");
  close(planted);

  change("UPDATE agents SET keys = ? WHERE id = ?", JSON.stringify(keys), id);
  change("UPDATE agents SET key = ? WHERE name = 'ana'", JSON.stringify({ pub: newPair().pub, sig: "made up" }));
  const swapped = create(db.dir, TALK);
  swapped.locks.unlock("emilia", passes.emilia);
  expect(textsOf(swapped.find("TRUE"))).toEqual(["the real one"]);
  expect(swapped.locks.rowOf("ana").keys).toEqual({});
  swapped.sql("UPDATE agents SET key = json_set(key, '$.pub', ?) WHERE name = 'emilia'", newPair().pub);
  expect(() => swapped.locks.unlock("emilia", passes.emilia)).toThrow("somebody changed it");
  close(swapped);
});

test("who loses their access opens nothing of what is in the file after, now or when one of the others comes", () => {
  const only = { quiet: PEOPLE };
  const db = create(undefined, only);
  for (const name of PEOPLE) db.locks.unlock(name, passes[name]);
  const old = say(db, "quiet", "the old plan was a picnic");
  const had = Buffer.from(db.locks.open.get(db.locks.rootOf("quiet")));
  expect(show(had, kept(db.db, old.id).place, kept(db.db, old.id).stored).text).toBe("the old plan was a picnic");
  out(db, "ana");
  say(db, "quiet", "the new plan is a regatta");
  expect(db.locks.rowOf("ana").keys).toEqual({});
  for (const { id } of db.sql("SELECT id FROM messages")) expect(() => show(had, kept(db.db, id).place, kept(db.db, id).stored)).toThrow();
  close(db);

  const again = create(db.dir, only);
  out(again, "bruno");
  expect(keptOf(again, "quiet")).toStartWith("!");
  const { sealed } = kept(again.db, old.id).stored;
  again.locks.unlock("emilia", passes.emilia);
  expect(keptOf(again, "quiet")).not.toStartWith("!");
  expect(kept(again.db, old.id).stored.sealed).not.toBe(sealed);
  expect(textsOf(again.find("TRUE"))).toEqual(["the old plan was a picnic", "the new plan is a regatta"]);
  close(again);
});

test("what only one person read comes back with their code after they lose their access, and with nothing else", () => {
  const db = create(undefined, { diary: ["ana"] });
  db.locks.unlock("emilia", passes.emilia);
  db.locks.unlock("ana", passes.ana);
  say(db, "diary", "the lighthouse was closed");
  const code = db.locks.code("ana");
  out(db, "ana");
  db.locks.settle();
  expect(db.find("TRUE")[0].content.closed).toBe(true);
  db.sql("UPDATE agents SET password = 'another hash' WHERE name = 'ana'");
  db.locks.unlock("ana", passes.bruno); // whoever opened the invitation
  expect(db.find("TRUE")[0].content.closed).toBe(true);
  expect(() => db.locks.code("ana")).toThrow("use the recovery code that you have first");
  db.locks.recover("ana", code, passes.bruno);
  expect(textsOf(db.find("TRUE"))).toEqual(["the lighthouse was closed"]);
  expect(db.locks.code("ana")).not.toBe(code);
  close(db);
});

test("one code opens what a person held with each password that they had since then", () => {
  const only = { diary: ["ana"], notes: ["ana"], letters: ["ana"] };
  let db = create(undefined, only);
  const code = (db.locks.unlock("ana", passes.ana), db.locks.code("ana"));
  for (const [path, pass] of [["diary", passes.ana], ["notes", passes.bruno], ["letters", passes.emilia]]) {
    db.locks.unlock("ana", pass);
    say(db, path, `in ${path}`);
    close(db);
    db = create(db.dir, only);
  }
  const last = newKey();
  db.locks.unlock("ana", last);
  expect(textsOf(db.find("TRUE"))).toEqual(["", "", ""]);
  db.locks.recover("ana", code, last);
  close(db);
  db = create(db.dir, only);
  db.locks.unlock("ana", last);
  expect(textsOf(db.find("TRUE"))).toEqual(["in diary", "in notes", "in letters"]);
  db.locks.unlock("ana", passes.ana);
  db.locks.recover("ana", code, passes.ana); // it goes on working
  expect(textsOf(db.find("TRUE"))).toEqual(["in diary", "in notes", "in letters"]);
  close(db);
});

test("somebody can log in while a channel waits for another key, and after a message was changed in the file", () => {
  const only = { "top/mid": ["ana", "bruno"], top: ["emilia"] };
  const db = create(undefined, only);
  db.fenced = (path) => path === "top/mid";
  for (const name of PEOPLE) db.locks.unlock(name, passes[name]);
  for (const path of ["top", "top/mid"]) say(db, path, `in ${path}`);
  close(db);
  const again = create(db.dir, only);
  again.locks.unlock("ana", newKey());
  again.locks.unlock("bruno", passes.bruno); // ana gets the key from bruno while the one of top is closed
  expect(textsOf(again.find("TRUE"))[1]).toBe("in top/mid");
  expect(again.locks.rootOf("top/mid")).toBe(again.channelId("top/mid"));
  close(again);

  const broken = create(db.dir, only);
  broken.fenced = (path) => path === "top/mid";
  broken.locks.settle();
  out(broken, "ana");
  broken.sql("UPDATE messages SET content = jsonb_set(content, '$.sealed', 'a.b.c') WHERE channel = ?", broken.channelId("top/mid"));
  const warned = spyOn(console, "error").mockImplementation(() => {});
  broken.locks.unlock("bruno", passes.bruno);
  expect(warned.mock.calls.flat().join()).toContain("#top/mid stays with the key that it had");
  warned.mockRestore();
  expect(broken.locks.people.has("bruno")).toBe(true);
  close(broken);
});

test("who has no password gets no key", () => {
  const db = create(undefined, { quiet: PEOPLE });
  for (const name of PEOPLE) db.locks.unlock(name, passes[name]);
  say(db, "quiet", "a picnic");
  out(db, "ana");
  say(db, "quiet", "a regatta");
  db.locks.settle();
  expect(db.locks.rowOf("ana").keys).toEqual({});
  close(db);
});

test("the code brings back what was held before, and keeps what came with the new password", () => {
  const only = { diary: ["ana"], quiet: ["ana", "emilia"], later: ["ana"] };
  const db = create(undefined, only);
  for (const name of ["ana", "emilia"]) db.locks.unlock(name, passes[name]);
  say(db, "diary", "the lighthouse was closed");
  say(db, "quiet", "a picnic");
  const code = db.locks.code("ana");
  db.locks.unlock("ana", passes.bruno);
  say(db, "later", "it opened again");
  db.locks.renew(db.locks.rootOf("quiet"));
  db.locks.recover("ana", code, passes.bruno);
  close(db);
  const again = create(db.dir, only);
  again.locks.unlock("ana", passes.bruno);
  expect(textsOf(again.find("TRUE")).filter((text) => !text.startsWith("has a new key"))).toEqual(["the lighthouse was closed", "a picnic", "it opened again"]);
  close(again);
});

test("a channel that becomes private while its key is closed waits for it, and nothing goes to the key of the others", () => {
  const only = { quiet: PEOPLE };
  const db = create(undefined, only);
  db.locks.unlock("emilia", passes.emilia);
  say(db, "quiet/plans", "a picnic");
  const old = db.locks.rootOf("quiet/plans");
  close(db);

  const again = create(db.dir, only);
  again.fenced = (path) => path === "quiet/plans";
  again.locks.settle();
  expect(again.locks.rootOf("quiet/plans")).toBe(old);
  expect(() => say(again, "quiet/plans", "a regatta")).toThrow("closed");
  again.locks.unlock("emilia", passes.emilia);
  expect(again.locks.rootOf("quiet/plans")).toBe(again.channelId("quiet/plans"));
  say(again, "quiet/plans", "a regatta");
  expect(textsOf(again.find("TRUE"))).toEqual(["a picnic", "a regatta"]);

  again.fenced = () => false;
  again.locks.settle();
  expect(again.locks.rootOf("quiet/plans")).toBe(old);
  expect(textsOf(again.find("TRUE"))).toEqual(["a picnic", "a regatta"]);
  again.fenced = (path) => path === "quiet/new";
  const { id } = say(again, "quiet/new", "a secret");
  expect(() => show(again.locks.open.get(old), kept(again.db, id).place, kept(again.db, id).stored)).toThrow();
  close(again);
});

test("what a message said before is sealed too", () => {
  const db = create();
  const { id } = say(db, "home", "the first draft about walruses");
  db.amend(db.find("m.id = ?", id)[0], "ana", { text: "a second draft about narwhals" });
  db.amend(db.find("m.id = ?", id)[0], "emilia", { text: "a third draft about belugas", stopped: true });
  const [message] = db.find("m.id = ?", id);
  expect(message).toMatchObject({ content: { text: "a third draft about belugas", stopped: true }, said: "the first draft about walruses", edited: { author: "emilia", versions: 3 } });
  expect(db.versions(message).map(({ author, text }) => `${author}: ${text}`)).toEqual(["emilia: the first draft about walruses", "ana: a second draft about narwhals", "emilia: a third draft about belugas"]);
  expect(db.find("m.content ->> '$.stopped' IS NOT NULL")).toHaveLength(1);
  close(db);
  for (const word of ["walruses", "narwhals", "belugas"]) expect(outside(db.dir)).not.toContain(word);
});

test("the goal and the description are sealed too, with what they were, and nobody changes them while they are closed", () => {
  const db = create();
  const { channel: id } = say(db, "home/trip", "we go");
  db.startGoal(id, "find the walruses");
  db.editRow("channels", id, { goal: "find the narwhals", description: "by the fjord", status: null, deadline: "2027-01-31" }, "ana");
  const read = (from) => from.channelRows().find((row) => row.id === id);
  expect(read(db)).toEqual({ id, path: "home/trip", goal: "find the narwhals", description: "by the fjord", deadline: "2027-01-31" });
  expect(db.logOf("channels", id).map(({ was }) => was)).toEqual([{ goal: "find the walruses", description: null, deadline: null }]);
  const had = db.sql("SELECT goal FROM channels WHERE id = ?", id)[0].goal;
  db.locks.renew(db.channelId("home"));
  expect(db.sql("SELECT goal FROM channels WHERE id = ?", id)[0].goal).not.toBe(had);
  expect([read(db).goal, db.logOf("channels", id)[0].was.goal]).toEqual(["find the narwhals", "find the walruses"]);
  close(db);
  for (const word of ["walruses", "narwhals", "fjord"]) expect(outside(db.dir)).not.toContain(word);

  const again = create(db.dir);
  expect(read(again).goal).toBe("find the narwhals");
  again.locks.open.clear();
  expect(read(again)).toMatchObject({ goal: CLOSED, description: CLOSED, deadline: "2027-01-31" });
  expect(again.logOf("channels", id)[0].was).toEqual({ goal: CLOSED, description: null, deadline: null });
  expect(() => again.editRow("channels", id, { goal: "mine" }, "ana")).toThrow("is closed until");
  again.editRow("channels", id, { deadline: null }, "ana");
  expect(read(again).deadline).toBeUndefined();
  close(again);
});

test("a goal goes to the key of its channel when it becomes private, and waits for the one of before", () => {
  const db = create(undefined, { quiet: PEOPLE });
  db.locks.unlock("emilia", passes.emilia);
  const id = db.channelId("quiet/plans");
  db.startGoal(id, "find the walruses");
  close(db);
  const again = create(db.dir, { quiet: PEOPLE });
  again.fenced = (path) => path === "quiet/plans";
  expect(() => again.startGoal(id, "mine")).toThrow("closed");
  again.locks.unlock("emilia", passes.emilia);
  expect(again.locks.rootOf("quiet/plans")).toBe(id);
  expect(again.channelRows().find((row) => row.id === id).goal).toBe("find the walruses");
  close(again);
});

test("a channel where nothing was said yet gets its key after its date, its name or its status change", () => {
  const db = create();
  for (const path of ["fresh", "home/fresh"]) {
    const id = db.channelId(path);
    db.editRow("channels", id, { deadline: "2027-01-31" }, "ana");
    db.change("channels", id, "ana", { name: "old" }, { name: "fresh" }, () => {});
    say(db, path, "at last");
    expect(db.find("m.channel = ?", id)[0].content.text).toBe("at last");
  }
  close(db);
});

test("a field inside another one is taken away, as in a database in clear", () => {
  const db = create();
  const { id } = db.save({ channel: db.channelId("home"), author: "guri", content: { text: "ok", end: { done: "it is met" } } });
  const read = () => db.find("m.id = ?", id)[0];
  db.amend(read(), "emilia", { end: { done: null, reopened: true } });
  expect(read().content).toEqual({ text: "ok", end: { reopened: true } });
  db.alter(id, { end: { reopened: null, until: 5 }, text: null });
  expect(read().content).toEqual({ end: { until: 5 } });
  close(db);
});

test("a new password keeps everything, and the code brings back what another password lost", async () => {
  const db = create(undefined, TALK);
  db.locks.unlock("emilia", passes.emilia);
  say(db, "ana/emilia", "kept through it all");
  const code = db.locks.code("emilia");
  expect(code).toMatch(/^([0-9a-f]{4}-){9}[0-9a-f]{4}$/);
  const next = await keyOf("another password", newSalt());
  db.locks.repass("emilia", next);
  close(db);

  const again = create(db.dir, TALK);
  again.locks.unlock("emilia", next);
  expect(textsOf(again.find("TRUE"))).toEqual(["kept through it all"]);
  close(again);

  // An invitation gave her another password: it opens another pair, which holds nothing.
  const lost = create(db.dir, TALK);
  lost.locks.unlock("emilia", passes.emilia);
  expect(lost.locks.open.size).toBe(0);
  expect(() => lost.locks.recover("emilia", code.replace(/.$/, (last) => last === "0" ? "1" : "0"), passes.emilia)).toThrow("not your recovery code");
  lost.locks.recover("emilia", code.toUpperCase(), passes.emilia);
  expect(textsOf(lost.find("TRUE"))).toEqual(["kept through it all"]);
  close(lost);
});

test("who comes back with another password gets the key from who stayed, and the channel says so", () => {
  const db = create(undefined, TALK);
  for (const name of TALK["ana/emilia"]) db.locks.unlock(name, passes[name]);
  say(db, "ana/emilia", "only for the two of us");
  close(db);

  const again = create(db.dir, TALK);
  again.locks.unlock("ana", passes.bruno);
  expect(again.locks.open.size).toBe(0);
  again.locks.unlock("emilia", passes.emilia);
  expect(again.find("TRUE").map(({ author, content }) => [author, content])).toEqual([["emilia", { text: "only for the two of us" }], ["ana", { text: "has a new key to read this: an invitation gave them another password", system: true }]]);
  close(again);
});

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

test("a channel that stops being private, with one inside that starts to be, moves whole or stays whole", () => {
  const only = { "top/mid": ["ana"], top: ["emilia"] };
  const db = create(undefined, only);
  let fences = ["top/mid"];
  const fence = (to) => { to.fenced = (path) => fences.includes(path); };
  fence(db);
  for (const name of ["emilia", "ana"]) db.locks.unlock(name, passes[name]);
  for (const path of ["top", "top/mid", "top/mid/low"]) say(db, path, `in ${path}`);
  close(db);
  const again = create(db.dir, only);
  fence(again);
  fences = ["top/mid/low"];
  again.locks.settle();
  again.locks.unlock("ana", passes.ana);
  expect(textsOf(again.find("TRUE"))).toEqual(["", "in top/mid", "in top/mid/low"]);
  again.locks.unlock("emilia", passes.emilia);
  expect(textsOf(again.find("TRUE"))).toEqual(["in top", "in top/mid", "in top/mid/low"]);
  for (const path of ["top/mid", "top/mid/low"]) expect(again.locks.rootOf(path)).toBe(again.locks.ruleOf(path));
  close(again);
});

test("a name that becomes the one of an agent makes a private conversation of its channel, with nothing lost", () => {
  const db = create();
  say(db, "guri/zoe", "before her");
  db.sql("INSERT INTO agents (name) VALUES ('zoe')");
  say(db, "guri/zoe", "after her");
  expect(db.locks.rootOf("guri/zoe")).toBe(db.channelId("guri/zoe"));
  expect(textsOf(db.find("TRUE"))).toEqual(["before her", "after her"]);
  close(db);
});

test("a private channel that changes its name keeps its own key", () => {
  const guri = createGuri();
  guri.create("quiet", "emilia");
  convert(guri, KEY, join(guri.dir, "chat.before.db"));
  const id = guri.create("quiet/plans", "emilia");
  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, "quiet/plans": { private: true } } });
  guri.readConfig();
  guri.send("a regatta", { channel: id, author: "emilia" });
  const { key } = guri.sql("SELECT key FROM channels WHERE id = ?", id)[0];
  guri.rename(id, "races", "emilia");
  guri.readConfig();
  expect(guri.channelPath(id)).toBe("quiet/races");
  expect([guri.locks.rootOf("quiet/races"), guri.locks.ruleOf("quiet/races"), guri.sql("SELECT key FROM channels WHERE id = ?", id)[0].key]).toEqual([id, id, key]);
  expect(guri.find("m.channel = ?", id).at(-1).content.text).toBe("a regatta");
  closeGuri(guri);
});

test("who lost their recovery code can give up what only it opens, and gets another one", () => {
  const db = create(undefined, { diary: ["ana"] });
  db.locks.unlock("ana", passes.ana);
  say(db, "diary", "the lighthouse was closed");
  db.locks.code("ana");
  close(db);
  const again = create(db.dir, { diary: ["ana"] });
  again.locks.unlock("ana", passes.bruno);
  expect(() => again.locks.code("ana")).toThrow("use the recovery code");
  const code = again.locks.code("ana", { giveUp: true });
  again.locks.recover("ana", code, passes.bruno);
  expect([again.locks.needsCode("ana"), again.find("TRUE")[0].content.closed]).toEqual([false, true]);
  close(again);
});
