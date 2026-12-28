/** A person deletes what they wrote, whoever read it. */
import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { canDelete } from "../../src/editing.js";
import { stateKey } from "../../src/guri.js";
import { cutOut } from "../../src/label.js";
import { seenBy } from "../../src/rows.js";
import * as sealed from "../sealed.js";
import { chatWith, close, createGuri, lastRead, provider, say, settle, until } from "../setup.js";

const HOME = "guri/emilia";
let guri;
afterEach(() => close(guri));

const idOf = (text) => guri.find("m.content ->> '$.text' = ?", text)[0].id;
const remove = (id, person = "emilia") => guri.call("DELETE /messages/:id", { id }, { person });
/** What is written anywhere of the database. */
const saved = () => JSON.stringify(guri.sql("SELECT json(content) AS content, json(log) AS log FROM messages"));
const search = (q, person = "emilia") => guri.call("GET /messages", { q }, { person });
const reopen = () => {
  const { dir } = guri;
  close(guri);
  guri = createGuri(dir);
};

test("what an agent read goes away from the data, the search, the quotes and its next turns, also after guri opens again", async () => {
  guri = createGuri();
  await say(guri, "the SECRET is blue", HOME);
  const id = idOf("the SECRET is blue");
  guri.call("PATCH /messages/:id", { id, text: "the SECRET is red" }, { person: "emilia" });
  await guri.call("POST /messages", { channel: HOME, text: "about that", quote: id }, { person: "emilia" });
  await settle(guri);
  expect(lastRead()).toContain("SECRET");

  expect(remove(id)).toEqual({ text: "the SECRET is red" });
  expect(saved()).not.toContain("SECRET");
  expect(search("SECRET")).toEqual([]);
  expect(seenBy(guri, "emilia").messages("m.id = ?", id)).toEqual([]);
  expect(seenBy(guri, "emilia").messages("m.id = ?", idOf("about that"))[0].content.quote).toEqual({ id });
  await say(guri, "one more", HOME);
  expect(lastRead()).not.toContain("SECRET");
  expect(lastRead()).toContain("about that");
  const live = provider.requests.at(-1).messages.slice(0, -1);
  reopen();
  await say(guri, "and another", HOME);
  expect(provider.requests.at(-1).messages.slice(1, live.length)).toEqual(live.slice(1)); // the first one says how the channel is
  expect(() => remove(id)).toThrow("no message with that id");
});

test("the turn that a message started goes on to its end, and the next one knows nothing of it", async () => {
  guri = createGuri();
  const answer = Promise.withResolvers();
  provider.answers = [answer.promise, "it is a file", "fine"];
  guri.send("look for the SECRET", { channel: HOME, author: "emilia" });
  await until(() => provider.requests.length);
  remove(idOf("look for the SECRET"));
  answer.resolve([["channels", {}]]);
  await settle(guri);
  expect(guri.find("c.path = ? AND m.content ->> '$.text' <> ''", HOME).map(({ content }) => content.text)).toEqual(["it is a file"]);
  await say(guri, "thanks", HOME);
  expect(lastRead()).not.toContain("SECRET");
  expect(lastRead()).toContain("it is a file");
});

test("between people only the author deletes, and it is not new for the other one anymore", () => {
  guri = createGuri();
  guri.saveAgent({ name: "ana", password: "x" });
  const channel = guri.enter("@ana", "emilia");
  const { id } = guri.send("the SECRET", { channel, author: "emilia" });
  const unseen = () => guri.attention.countsOf("ana").get(channel)?.unseen ?? 0;
  expect(unseen()).toBe(1);
  expect(() => remove(id, "ana")).toThrow("only who wrote");
  expect(search("SECRET", "ana")).toHaveLength(1);
  remove(id);
  expect(unseen()).toBe(0);
  expect(search("SECRET", "ana")).toEqual([]);
});

test("what guri says in the name of a person is not theirs to delete", () => {
  guri = createGuri();
  guri.create("terminal/trip", "emilia");
  expect(() => remove(idOf("opened a subchannel"))).toThrow("cannot be deleted");
});

test("the sentence that a plugin wrote of a chat goes with any message of it", async () => {
  guri = createGuri();
  provider.at.terminal = [[chatWith({ agent: "guri", text: "do it", goal: "it is done", name: "page" })], "I asked"];
  await say(guri, "@guri go", "terminal");
  const path = "guri/emilia/page";
  await say(guri, "the SECRET", path);
  const opening = () => guri.find("m.id = ?", guri.chats.openingOf(guri.channelId(path)).id)[0];
  guri.alter(opening().id, { summary: { key: "1", text: "about the SECRET", by: "board" } });
  remove(idOf("the SECRET")); // the agent said more after it
  expect(opening().content.summary).toBeUndefined();
  const [shown] = seenBy(guri, "emilia").messages("m.id = ?", opening().id);
  expect([shown.content.opens, canDelete({ state: { person: shown.author } }, shown)]).toEqual([true, false]);
  expect(() => remove(opening().id, opening().author)).toThrow("Archive it to end it");
});

test("what compacted the conversation loses the text too, also the answers and the tools that say it", async () => {
  guri = createGuri();
  await say(guri, "the SECRET\nis 47", HOME);
  provider.answers = ["You said:\n> the SECRET\n> is 47, and SECRETARY stays"];
  await say(guri, "/compact", HOME);
  await say(guri, "the SECRET plan", HOME);
  provider.answers = [[["compact", {}]], "You want the SECRET plan, and SECRETARY stays", "Compacted"];
  guri.send("the SECRET order", { channel: HOME, author: "emilia" });
  await settle(guri);
  expect(guri.states.get(stateKey("guri", guri.channelId(HOME))).summary).toContain("the SECRET order");
  for (const text of ["the SECRET\nis 47", "the SECRET plan", "the SECRET order"]) remove(idOf(text));
  expect(saved()).not.toMatch(/SECRET(?!ARY)/);
  await say(guri, "and now", HOME);
  expect(lastRead()).toContain("SECRETARY");
  expect(lastRead()).not.toMatch(/SECRET(?!ARY)/);
});

test("a turn that compacts copies nothing of what was deleted while it ran", async () => {
  guri = createGuri();
  const answer = Promise.withResolvers();
  await say(guri, "hello", HOME);
  provider.requests.length = 0;
  provider.answers = [[["compact", {}]], "SUMMARY", answer.promise];
  guri.send("the SECRET", { channel: HOME, author: "emilia" });
  await until(() => provider.requests.length === 3);
  remove(idOf("the SECRET"));
  answer.resolve("Compacted");
  await settle(guri);
  expect(guri.states.get(stateKey("guri", guri.channelId(HOME))).summary).toStartWith("SUMMARY");
  expect(saved()).not.toContain("SECRET");
});

test("a summary that is being written loses what was deleted meanwhile, by a person or by a tool", async () => {
  guri = createGuri();
  await say(guri, "hello", HOME);
  await say(guri, "the SECRET is blue", HOME);
  const compacts = async (text, answers, requests) => {
    const summary = Promise.withResolvers();
    provider.requests.length = 0;
    provider.answers = answers(summary.promise);
    guri.send(text, { channel: HOME, author: "emilia" });
    await until(() => provider.requests.length === requests);
    remove(idOf("the SECRET is blue"));
    summary.resolve("They said: the SECRET is blue. All is well");
    await settle(guri);
    expect(guri.states.get(stateKey("guri", guri.channelId(HOME))).summary).toStartWith("They said: [deleted]. All is well");
    expect(saved()).not.toContain("SECRET");
  };
  await compacts("/compact", (summary) => [summary], 1);
  await say(guri, "the SECRET is blue", HOME);
  await compacts("make it short", (summary) => [[["compact", {}]], summary, "Compacted"], 2);
});

test("a short text is only cut where it has the whole line", () => {
  const text = "ok\n[emilia in guri/emilia, 2026-12-28] ok\n> ok\nIt is ok, the book is ok\nok then\ntokens";
  expect(cutOut(text, ["ok"])).toBe("[deleted]\n[emilia in guri/emilia, 2026-12-28] [deleted]\n> [deleted]\nIt is ok, the book is ok\nok then\ntokens");
  expect(cutOut("the SECRET plan, the SECRET planning", ["the SECRET plan"])).toBe("[deleted], the SECRET planning");
});

test("who edits a message that waits keeps its image, and who removes it does not", async () => {
  guri = createGuri();
  mkdirSync(guri.images, { recursive: true });
  const name = `${"4".repeat(16)}.jpg`;
  writeFileSync(join(guri.images, name), "a picture");
  const answer = Promise.withResolvers();
  provider.answers = [answer.promise];
  guri.send("work", { channel: HOME, author: "emilia" });
  await until(() => provider.requests.length);
  const { id } = guri.send(`look [image ${name}]`, { channel: HOME, author: "emilia" });
  const { text } = guri.call("DELETE /messages/:id", { id, unread: true }, { person: "emilia" });
  expect(existsSync(join(guri.images, name))).toBe(true);
  remove(guri.send(text, { channel: HOME, author: "emilia" }).id);
  expect(existsSync(join(guri.images, name))).toBe(false);
  answer.resolve("done");
  await settle(guri);
});

test("the image that only a deleted message had goes away, also one of before a change, and nobody opens it by its name", () => {
  guri = createGuri();
  mkdirSync(guri.images, { recursive: true });
  const [first, second, shared] = ["1", "2", "3"].map((digit) => `${digit.repeat(16)}.jpg`);
  for (const name of [first, second, shared]) writeFileSync(join(guri.images, name), "a picture");
  const send = (text, author = "emilia") => guri.send(text, { channel: "terminal", author }).id;
  const id = send(`[image ${first}] [image ${shared}]`);
  guri.call("PATCH /messages/:id", { id, text: `[image ${second}] [image ${shared}]` }, { person: "emilia" });
  guri.create("sales", "ana");
  const other = guri.send(`mine too [image ${shared}]`, { channel: "sales", author: "ana" }).id;
  const there = () => [first, second, shared].map((name) => existsSync(join(guri.images, name)));

  remove(id);
  expect(there()).toEqual([false, false, true]);
  send(`[image ${second}]`);
  expect(() => guri.call("GET /images/:name", { name: second }, { person: "emilia" })).toThrow("there is no image");
  guri.call("PATCH /messages/:id", { id: other, text: "nothing" }, { person: "ana" });
  remove(send(`[image ${shared}]`));
  expect(there()).toEqual([false, false, true]); // the change of the other one still has it
  remove(other, "ana");
  expect(there()).toEqual([false, false, false]);
});

test("in an encrypted database an image stays while a closed channel could have it", () => {
  const db = sealed.create();
  const name = `${"1".repeat(16)}.jpg`;
  sealed.say(db, "ana/bruno", `[image ${name}]`, "ana");
  sealed.say(db, "terminal", "hello");
  expect([db.isNamed(name), db.isNamed("other.jpg")]).toEqual([true, false]);
  db.locks.open.delete(db.channelId("ana/bruno"));
  expect(db.isNamed("other.jpg")).toBe(true);
  sealed.close(db);
});

test("no byte of it is left in the files, also when another program was reading them, which nobody waits for", async () => {
  guri = createGuri();
  const inFiles = () => ["chat.db", "chat.db-wal"].some((name) => readFileSync(join(guri.dir, name)).includes("SECRET"));
  const send = () => guri.send("the SECRET", { channel: "terminal", author: "emilia" }).id;
  remove(send());
  expect(inFiles()).toBe(false);

  const id = send();
  const reader = new Database(join(guri.dir, "chat.db"), { readonly: true });
  reader.exec("BEGIN");
  reader.query("SELECT count(*) FROM messages").get();
  const began = performance.now();
  remove(id);
  expect(performance.now() - began).toBeLessThan(1_000);
  guri.send("the others go on", { channel: "terminal", author: "emilia" });
  expect(inFiles()).toBe(true);
  reader.exec("COMMIT");
  reader.close();
  await until(() => !inFiles());
});
