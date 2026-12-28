/** What the bots do for a person who loses their access. Their name can be of somebody else later, who did not ask for it. */
import { afterEach, expect, setSystemTime, test } from "bun:test";
import { partOf, seenBy } from "../../src/rows.js";
import { attendRoutines, chatWith, close, createGuri, provider, settle, until } from "../setup.js";

let guri;
afterEach(() => {
  setSystemTime();
  close(guri);
});
const texts = (path) => guri.find("c.path = ?", path).map(({ content }) => content.text);
const write = (text, channel, author) => guri.send(text, { channel, author });
const NOWHERE = "cannot run commands: there is no isolated place for them yet"; // said once, when somebody who is not the owner writes
const join = (name) => guri.sessions.setPassword(name, { password: "another one", code: guri.sessions.invite(name).code }, {});

test("their turns that run or wait stop, and the ones of others go on", async () => {
  guri = createGuri();
  guri.create("trip", "emilia");
  guri.join("trip", "ana");
  provider.at = { trip: [new Promise(() => {}), "for emilia"] };
  write("@guri first", "trip", "ana");
  await until(() => guri.turns.size === 1);
  write("@guri of emilia", "trip", "emilia");
  write("@guri second", "trip", "ana");
  await Bun.sleep(5); // its time has to be before
  guri.sessions.remove("ana", "emilia");
  await join("ana");
  await settle(guri);
  expect(texts("trip").filter(Boolean)).toEqual(["@guri first", NOWHERE, "@guri of emilia", "@guri second", "emilia stopped guri.", "for emilia", "emilia stopped guri."]);

  provider.at = { trip: ["for the new one"] };
  write("@guri hello", "trip", "ana");
  await settle(guri);
  expect(texts("trip").at(-1)).toBe("for the new one");
});

test("what they asked is not answered together with what somebody new with their name asks", async () => {
  guri = createGuri();
  guri.create("trip", "emilia");
  guri.join("trip", "ana");
  const busy = Promise.withResolvers();
  provider.at = { trip: [busy.promise, "for the new one"] };
  write("@guri of emilia", "trip", "emilia");
  await until(() => guri.turns.size === 1);
  write("@guri old", "trip", "ana");
  await Bun.sleep(5);
  guri.sessions.remove("ana", "emilia");
  await join("ana");
  write("@guri new", "trip", "ana");
  busy.resolve("for emilia");
  await settle(guri);
  expect(texts("trip").filter(Boolean)).toEqual(["@guri of emilia", "@guri old", NOWHERE, "@guri new", "for emilia", "emilia stopped guri.", "for the new one"]);
});

test("a chat of theirs that waits for a time does not go on then", async () => {
  setSystemTime(new Date("2030-01-01T08:00Z"));
  guri = createGuri();
  const page = "guri/ana/page";
  provider.at = { terminal: [[chatWith({ agent: "guri", text: "do page", goal: "page is there", name: "page" })], "I asked for it"], [page]: [[["call", { path: "chat/wait", input: JSON.stringify({ until: "2030-01-01T09:00" }) }]], "later", "wrong"] };
  write("@guri do it", "terminal", "ana");
  await settle(guri);
  expect(texts(page)).toContain("later");
  setSystemTime(new Date("2030-01-01T08:10Z"));
  guri.sessions.remove("ana", "emilia");
  await join("ana");
  const before = texts(page);
  setSystemTime(new Date("2030-01-01T09:01Z"));
  guri.pump();
  await settle(guri);
  expect(texts(page)).toEqual(before);
});

test("their routines do not run, and somebody new with their name does not see them", async () => {
  guri = createGuri();
  setSystemTime(new Date("2030-01-01T08:00Z"));
  const routine = (text, person) => guri.call("POST /routines", { first: "09:00", every: "1d", text }, { person });
  const mine = async (person) => (await guri.call("GET /routines", {}, { person })).rows.filter(({ status }) => status === "Active").map(({ title }) => title);
  await routine("read the mail of ana", "ana");
  await routine("water the plants", "emilia");
  setSystemTime(new Date("2030-01-01T08:10Z"));
  guri.sessions.remove("ana", "emilia");
  for (const [day, joins] of [["01", false], ["02", true]]) {
    if (joins) await join("ana");
    setSystemTime(new Date(`2030-01-${day}T09:01Z`));
    await attendRoutines(guri);
    await settle(guri);
  }
  expect(guri.find("json_type(m.content, '$.asked') = 'integer'").map(({ author }) => author)).toEqual(["emilia", "emilia"]);
  expect([await mine("ana"), await mine("emilia")]).toEqual([[], ["water the plants"]]);
  await routine("hers", "ana");
  expect(await mine("ana")).toEqual(["hers"]);
});

test("who gets their name sees nothing of their private conversations, and the other person of one still does", async () => {
  guri = createGuri();
  setSystemTime(new Date("2030-01-01T08:00Z"));
  provider.answers.push("about the key", "noted", "for the new one");
  const old = write("the key of ana is under the mat", "@guri", "ana");
  write("see you, key", "@emilia", "ana");
  await settle(guri);
  guri.create("guri/ana/secret", "ana", "ana", "find the key");
  await settle(guri);
  setSystemTime(new Date("2030-01-01T08:10Z"));
  guri.sessions.remove("ana", "emilia");
  await join("ana");
  expect(() => guri.send("what is this?", { channel: "@guri", author: "ana", quote: old.id })).toThrow("there is no message with that id");
  const texts = async (person) => (await guri.call("GET /messages", {}, { person })).map(({ content }) => content.text);
  const found = async (person) => (await guri.call("GET /search", { q: "from:ana key" }, { person })).flatMap(({ items }) => items.map(({ title }) => title));
  expect((await texts("ana")).join()).not.toContain("key");
  expect((await guri.call("GET /messages", { q: "key" }, { person: "ana" }))).toEqual([]);
  expect(await found("ana")).toEqual([]);
  expect((await guri.call("GET /channels", {}, { person: "ana" })).map(({ name }) => name)).not.toContain("@guri/secret");
  expect(await texts("emilia")).toContain("see you, key");
  expect(await found("emilia")).toContain("see you, key");

  write("what do you know?", "@guri", "ana");
  await settle(guri);
  expect(JSON.stringify(provider.requests.at(-1).messages)).not.toContain("under the mat");
  expect(await texts("ana")).toContain("for the new one");
});

test("a page of the history has as many messages as there are to see, with others hidden among them", async () => {
  guri = createGuri();
  setSystemTime(new Date("2030-01-01T08:00Z"));
  for (const text of ["old 1", "old 2"]) write(text, "@emilia", "ana");
  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, "terminal/secret": { private: true } } });
  for (const text of ["one", "two", "three"]) write(text, "terminal", "ana");
  guri.create("terminal/secret", "emilia"); // it is said in #terminal, only to who reads it
  setSystemTime(new Date("2030-01-01T08:10Z"));
  guri.sessions.remove("ana", "emilia");
  await join("ana");
  for (const text of ["new 1", "new 2"]) write(text, "@ana", "emilia");
  const page = (person, channel, bounds = {}) => partOf(seenBy(guri, person), channel && guri.enter(channel, person), bounds, 3).map(({ content }) => content.text);
  expect(page("ana", "terminal")).toEqual(["one", "two", "three"]);
  expect(page("ana", "@emilia", { after: 0 })).toEqual(["new 1", "new 2"]);
  expect(page("ana", undefined, { after: 0 })).toEqual(["one", "two", "three"]);
  expect(page("emilia", "@ana", { after: 0 })).toEqual(["old 1", "old 2", "new 1"]);
});

test("the other person of a private conversation can quote what was said before, and who has the name now does not read it", async () => {
  guri = createGuri();
  setSystemTime(new Date("2030-01-01T08:00Z"));
  const old = write("the key is under the mat", "@emilia", "ana");
  setSystemTime(new Date("2030-01-01T08:10Z"));
  guri.sessions.remove("ana", "emilia");
  await join("ana");
  const { id } = guri.send("I remember", { channel: "@ana", author: "emilia", quote: old.id });
  const quoted = (person) => seenBy(guri, person).messages("m.id = ?", id)[0].content.quote;
  expect(quoted("emilia").text).toBe("the key is under the mat");
  expect(quoted("ana")).toEqual({ id: old.id });
  expect(guri.quotes.whole(guri.find("m.id = ?", id)[0]).quoted).toBeUndefined();
  expect(() => guri.send("what is it?", { channel: "@emilia", author: "ana", quote: old.id })).toThrow("there is no message with that id");
});
