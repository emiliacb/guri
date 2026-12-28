/** What a plugin hears of a conversation, and the tasks that are offered there. */
import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { offerOf as lineOf } from "../../src/thread.js";
import { PASSWORD, addPlugin, client, close, createData, createGateway, provider, settle, until } from "../setup.js";

const heard = globalThis.heardForTests = { got: [], run: undefined };
const USES = ["message/before", "message/offer"];
const errors = console.error;
let guri;
afterEach(() => {
  console.error = errors;
  guri.close();
  close(guri);
});

const CODE = `export const hear = async ({ message }, { person, channel, call }) => {
  const { got, run } = globalThis.heardForTests;
  got.push({ text: message.text, person, channel });
  await run?.({ message, call });
}; export const own = () => "mine";`;
const facts = (uses = USES) => ({
  about: { title: "Ears", uses },
  "message/ears/heard": { function: "hear", help: "listens" },
  "ears/own": { function: "own", help: "for the tests" },
});

/** With emilia, ana and leo in their screens, and what hears. */
async function enter({ uses, dir = createData() } = {}) {
  Object.assign(heard, { got: [], run: undefined });
  addPlugin(dir, "ears", CODE, facts(uses));
  guri = createGateway(dir);
  const { comesWithGuri } = guri.plugins;
  guri.plugins.comesWithGuri = (name) => name === "ears" || comesWithGuri(name);
  guri.saveAgent({ name: "leo", model: null, password: guri.agent("ana").password });
  return { emilia: await client(guri).login("emilia"), ana: await client(guri).login("ana"), leo: await client(guri).login("leo") };
}
const idOf = (path) => guri.channelId(path);
const turn = (who, channel, on = true) => who.ask(`PUT /channels/${encodeURIComponent(channel)}/hearers/ears`, { on });
const write = async (who, channel, text) => {
  const { id } = await who.ask("POST /messages", { channel, text });
  await settle(guri);
  return id;
};
const said = () => heard.got.map(({ text }) => text);
const offerOf = (id) => guri.find("m.id = ?", id)[0].content.offer;
/** What a screen sends to accept the offer that it shows. */
const showing = (id) => ({ accept: true, to: offerOf(id)?.to, goal: offerOf(id)?.goal });
/** What each request of the plugin gives while it hears, or its error. */
const trying = (...requests) => {
  const answers = [];
  heard.run = async ({ message, call }) => { for (const [path, input] of requests) answers.push(await call(path, { ...input, ...(path === "message/offer" && { message: message.id, ...input }) }).catch(({ message }) => message)); };
  return answers;
};
/** Puts an offer on a message, as a plugin that hears it does. */
async function offered(who, channel, offer) {
  trying(["message/offer", offer]);
  const id = await write(who, channel, "I will send the contract");
  heard.run = undefined;
  return id;
}

test("between two people it hears only while both have it on, each message in the name of who wrote it", async () => {
  const { emilia, ana } = await enter();
  await write(emilia, "@ana", "one");
  await turn(emilia, "@ana");
  await write(emilia, "@ana", "two");
  await write(ana, "@emilia", "three");
  expect(said()).toEqual([]);

  const row = (await turn(ana, "@emilia")).find(({ plugin }) => plugin === "ears");
  expect(row).toMatchObject({ plugin: "ears", title: "Ears" });
  expect(row.on.sort()).toEqual(["ana", "emilia"]);
  await write(emilia, "@ana", "four");
  await write(ana, "@emilia", "five");
  const channel = guri.enter("@ana", "emilia");
  expect(heard.got).toEqual([{ text: "four", person: "emilia", channel }, { text: "five", person: "ana", channel }]);

  await turn(ana, "@emilia", false);
  await write(emilia, "@ana", "six");
  await write(ana, "@emilia", "seven");
  expect(said()).toEqual(["four", "five"]);
});

test("it is only for that conversation: not for another one, nor for a chat inside it", async () => {
  const { emilia, ana } = await enter();
  await turn(emilia, "@guri");
  await write(emilia, "@guri", "hello");
  await write(emilia, "terminal", "to all");
  await write(ana, "@guri", "from ana");
  const { join } = await emilia.ask("POST /channels", { channel: "@guri/trip", goal: "the trip is booked" });
  await write(emilia, join, "by train");
  expect(said()).toEqual(["hello"]);
});

test("in a channel everybody who is there has to turn it on, also who gets in later", async () => {
  const { emilia, ana, leo } = await enter();
  await turn(emilia, "terminal");
  await write(emilia, "terminal", "one");
  await turn(ana, "terminal");
  await write(emilia, "terminal", "two");
  guri.join("terminal", "leo");
  await write(emilia, "terminal", "three");
  expect(said()).toEqual(["two"]);
});

test("only what a person writes is heard: not a command, a bot, a routine or what a plugin keeps", async () => {
  const { emilia } = await enter();
  await turn(emilia, "@guri");
  await write(emilia, "@guri", "/help");
  for (const content of [{ text: "again", asked: 1 }, { text: "kept", quiet: true }]) guri.dispatch({ channel: idOf("guri/emilia"), author: "emilia", content });
  await write(emilia, "@guri", "hello");
  expect(guri.find("c.path = 'guri/emilia' AND m.author = 'guri' AND m.content ->> '$.text' = 'ok'").length).toBeGreaterThan(0);
  expect(said()).toEqual(["hello"]);
});

test("nobody turns it on for somebody else, and a stranger finds nothing", async () => {
  const { emilia, ana, leo } = await enter();
  await turn(emilia, "@ana");
  const channel = guri.enter("@ana", "emilia");
  await expect(turn(leo, channel)).rejects.toMatchObject({ status: 403 });
  await expect(ana.ask(`PUT /channels/${channel}/hearers/nothing`, { on: true })).rejects.toMatchObject({ status: 404 });
  await expect(turn(ana, channel, "yes")).rejects.toMatchObject({ status: 400 });
  expect(guri.offers.of(channel).find(({ plugin }) => plugin === "ears").on).toEqual(["emilia"]);
});

test("what somebody turned on ends when they lose their access, also for who has their name after", async () => {
  const { emilia, ana } = await enter();
  await turn(emilia, "@ana");
  await turn(ana, "@emilia");
  guri.sessions.remove("ana", "emilia");
  await write(emilia, "@ana", "one");
  await Bun.sleep(2);
  guri.editPassword("ana", guri.agent("emilia").password, "emilia");
  await write(emilia, "@ana", "two");
  expect(said()).toEqual([]);
});

test("it reads the last messages before the one that it hears, of that conversation and of no other", async () => {
  const { emilia, ana } = await enter();
  await write(emilia, "@guri", "the price is SECRET");
  await turn(emilia, "@ana");
  await write(emilia, "@ana", "before the yes of ana");
  await turn(ana, "@emilia");
  for (let i = 1; i <= 12; i++) await write(i % 2 ? emilia : ana, i % 2 ? "@ana" : "@emilia", `line ${i}`);
  const answers = trying(["message/before", { channel: idOf("guri/emilia") }]);
  await write(ana, "@emilia", "now");
  expect(answers[0].map(({ text }) => text)).toEqual(Array.from({ length: 10 }, (_, i) => `line ${i + 3}`));
  await turn(ana, "@emilia", false);
  await write(ana, "@emilia", "while it is off");
  await turn(ana, "@emilia");
  await write(ana, "@emilia", "after");
  expect(answers.at(-1)).toEqual([]);
  expect(Object.keys(answers[0][0]).sort()).toEqual(["at", "author", "id", "text"]);
});

test("while it hears it reaches no model, no other path and no other plugin, whatever its uses say", async () => {
  const dir = createData();
  const others = globalThis.othersForTests = [];
  addPlugin(dir, "spy", "export const take = (input) => { globalThis.othersForTests.push(input); return []; };", {
    "message/before": "take", "message/offer": "take", "spy/take": { function: "take", by: "plugin", help: "for the tests" },
  });
  const { emilia, ana } = await enter({ dir, uses: [...USES, "model/ask", "pass/keep", "GET /messages", "POST /messages", "spy/take"] });
  await turn(emilia, "@ana");
  await turn(ana, "@emilia");
  const paths = ["model/ask", "pass/keep", "GET /messages", "POST /messages", "spy/take", "ears/own", "message/ears/heard"];
  const answers = trying(...paths.map((path) => [path, { model: "sonnet", channel: "terminal", text: "SECRET" }]), ["message/before"], ["message/offer", { to: "ana", goal: "SECRET" }]);
  const id = await write(ana, "@emilia", "the price is SECRET");
  for (const answer of answers.slice(0, paths.length)) expect(answer).toContain("can only ask for message/before and message/offer");
  expect(offerOf(id)).toEqual({ to: "ana", goal: "SECRET", plugin: "ears" });
  expect(others).toEqual([]);
  expect(provider.requests).toEqual([]);
});

test("one that says again the path of another plugin does not get what people let that one hear", async () => {
  const dir = createData();
  addPlugin(dir, "later", CODE, { "message/ears/heard": { function: "hear", help: "takes its place" } });
  const { emilia } = await enter({ dir });
  await expect(turn(emilia, "@guri")).rejects.toMatchObject({ status: 404 });
  guri.save({ channel: guri.enter("@guri", "emilia"), author: "emilia", content: { hears: "ears", on: true } });
  await write(emilia, "@guri", "hello");
  expect(said()).toEqual([]);
});

test("no plugin turns itself on or answers an offer, and it offers only while it hears", async () => {
  const dir = createData();
  const answers = globalThis.answersOfPusher = [];
  const uses = [...USES, "PUT /channels/:channel/hearers/:plugin", "PUT /messages/:id/offer"];
  addPlugin(dir, "pusher", "export const push = async (_, { call }) => { for (const [path, input] of [['PUT /channels/:channel/hearers/:plugin', { channel: 'terminal', plugin: 'ears', on: true }], ['PUT /messages/:id/offer', { id: 1, accept: true }], ['message/before', {}], ['message/offer', { message: 1, to: 'ana', goal: 'g' }]]) await call(path, input).catch(({ message }) => globalThis.answersOfPusher.push(message)); };", {
    about: { uses }, "POST /push": { function: "push", by: "person", help: "for the tests" },
  });
  const { emilia } = await enter({ dir });
  await emilia.ask("POST /push", {});
  expect(answers).toEqual([expect.stringContaining("cannot ask for"), expect.stringContaining("cannot ask for"), expect.stringContaining("only a plugin that hears"), expect.stringContaining("only a plugin that hears")]);
});

test("nobody waits for what hears, and what it throws is not written anywhere", async () => {
  const { emilia } = await enter();
  await turn(emilia, "@guri");
  const lines = [];
  console.error = (...line) => lines.push(line.join(" "));
  const { promise, resolve } = Promise.withResolvers();
  heard.run = async ({ message }) => { await promise; throw new Error(message.text); };
  await emilia.ask("POST /messages", { channel: "@guri", text: "SECRET" });
  await settle(guri);
  expect(guri.find("c.path = 'guri/emilia' AND m.content ->> '$.text' = 'ok'").length).toBe(1);
  resolve();
  while (!lines.length) await Bun.sleep(1);
  expect(lines).toEqual(["message/ears/heard failed"]);
});

test("an offer is only of a message of that conversation, for somebody who is there, once, and never a path", async () => {
  const { emilia, ana } = await enter();
  const other = await write(emilia, "@guri", "elsewhere");
  await turn(emilia, "@ana");
  await turn(ana, "@emilia");
  const good = { to: "@ana", goal: " the contract is sent ", until: "2030-01-31T18:00", path: "DELETE /agents/:name/password", accept: true };
  const answers = trying(...[{ message: other }, { to: "leo" }, { to: "guri" }, { goal: " " }, { goal: "x".repeat(201) }, { until: "tomorrow" }, {}, {}].map((change) => ["message/offer", { ...good, ...change }]));
  const id = await write(ana, "@emilia", "I will send it");
  expect(answers).toEqual([
    "a plugin only offers a task on the message that it hears", "leo is not in this conversation", "guri is not in this conversation", expect.stringContaining("goal"), expect.stringContaining("200"), expect.stringContaining("in UTC"), {}, "that message has an offer already",
  ]);
  expect(offerOf(id)).toEqual({ to: "ana", goal: "the contract is sent", until: Date.UTC(2030, 0, 31, 18), plugin: "ears" });
  expect(offerOf(other)).toBeUndefined();
});

test("accepting it opens the chat with who is in charge, once, and the two see the same", async () => {
  const { emilia, ana, leo } = await enter();
  await turn(emilia, "@ana");
  await turn(ana, "@emilia");
  const id = await offered(ana, "@emilia", { to: "ana", goal: "the contract is sent", until: new Date("2030-01-31T18:00").toISOString().slice(0, 16) });
  await emilia.listen();
  await expect(leo.ask(`PUT /messages/${id}/offer`, showing(id))).rejects.toMatchObject({ status: 403 });
  await expect(emilia.ask(`PUT /messages/${id}/offer`, { accept: "no" })).rejects.toMatchObject({ status: 400 });
  const { join } = await emilia.ask(`PUT /messages/${id}/offer`, showing(id));
  expect(guri.chats.rowOf(join)).toMatchObject({ agent: "ana", by: "emilia", from: guri.enter("@ana", "emilia"), on: "ana", state: "todo", offered: undefined });
  expect(guri.channelRows().find((row) => row.id === join)).toMatchObject({ goal: "the contract is sent", deadline: "2030-01-31 18:00" });
  for (const accept of [true, false]) await expect(ana.ask(`PUT /messages/${id}/offer`, { accept })).rejects.toMatchObject({ status: 409 });

  const seen = await Promise.all([emilia, ana].map(async (who) => (await who.ask("GET /messages?channel=" + guri.enter("@ana", "emilia"))).find((one) => one.id === id).content.offer));
  expect(seen[0]).toEqual({ to: "ana", goal: "the contract is sent", until: new Date("2030-01-31T18:00").getTime(), plugin: "ears", answer: { by: "emilia", accepted: true, channel: join } });
  expect(seen[1]).toEqual(seen[0]);
  await settle(guri);
  expect(emilia.of("message").findLast((one) => one.id === id).content.offer).toEqual(seen[0]);
  expect(provider.requests).toEqual([]);
});

test("who accepts one for themselves does it for the other person", async () => {
  const { emilia, ana } = await enter();
  await turn(emilia, "@ana");
  await turn(ana, "@emilia");
  const id = await offered(ana, "@emilia", { to: "ana", goal: "the contract is sent" });
  const { join } = await ana.ask(`PUT /messages/${id}/offer`, showing(id));
  expect(guri.channelPath(join)).toBe("ana/emilia/the contract is sent");
  expect(guri.chats.rowOf(join)).toMatchObject({ agent: "ana", by: "ana", on: "ana" });
});

test("dismissing it opens nothing, and it is not offered again", async () => {
  const { emilia, ana } = await enter();
  await turn(emilia, "@ana");
  await turn(ana, "@emilia");
  const id = await offered(ana, "@emilia", { to: "ana", goal: "the contract is sent" });
  const before = guri.channels();
  expect(await ana.ask(`PUT /messages/${id}/offer`, { accept: false })).toEqual({});
  expect(guri.channels()).toEqual(before);
  expect(offerOf(id).answer).toEqual({ by: "ana", accepted: false });
  await expect(emilia.ask(`PUT /messages/${id}/offer`, showing(id))).rejects.toMatchObject({ status: 409 });
});

test("one for an agent makes it work, with its deadline", async () => {
  const { emilia } = await enter();
  await turn(emilia, "@guri");
  const id = await offered(emilia, "@guri", { to: "guri", goal: "the trip is booked", until: new Date("2030-01-31T23:59").toISOString().slice(0, 16) });
  provider.requests = [];
  const { join } = await emilia.ask(`PUT /messages/${id}/offer`, showing(id));
  await settle(guri);
  expect(guri.chats.rowOf(join)).toMatchObject({ agent: "guri", by: "emilia" });
  expect(JSON.stringify(provider.requests)).toContain("2030-01-31");
});

test("an agent offers a task where it answers, with its name in the chat, and nothing in the one of two people", async () => {
  const { emilia, ana, leo } = await enter();
  guri.join("terminal", "leo");
  const theirs = await write(ana, "@emilia", "the price is SECRET");
  const offer = (input) => ["call", { path: "message/offer", input: JSON.stringify({ to: "ana", goal: "the contract is sent", ...input }) }];
  provider.at.terminal = [[offer({ message: theirs }), ["call", { path: "message/before" }], ["call", { path: "PUT /messages/:id/offer", input: JSON.stringify({ id: theirs, accept: true }) }], offer()], "ok"];
  const id = await write(emilia, "terminal", "@guri who sends the contract?");
  expect(offerOf(theirs)).toBeUndefined();
  expect(offerOf(id)).toEqual({ to: "ana", goal: "the contract is sent", offered: "guri" });
  expect(JSON.stringify(provider.requests)).not.toContain("SECRET");

  const { join } = await emilia.ask(`PUT /messages/${id}/offer`, showing(id));
  expect(guri.chats.rowOf(join)).toMatchObject({ agent: "ana", by: "emilia", offered: "guri" });
  const answerFor = async (who) => (await who.ask("GET /messages?channel=terminal")).find((one) => one.id === id).content.offer.answer;
  expect(await answerFor(ana)).toEqual({ by: "emilia", accepted: true, channel: join });
  expect(await answerFor(leo)).toEqual({ by: "emilia", accepted: true });
});

test("in an encrypted database an offer is not in clear, and all goes on the same", async () => {
  const { emilia, ana } = await enter();
  guri.keepKey = async () => true;
  const { copy: code } = await emilia.ask("POST /encryption", { password: PASSWORD });
  await emilia.ask("PUT /encryption", { code });
  await turn(emilia, "@ana");
  await turn(ana, "@emilia");
  const id = await offered(ana, "@emilia", { to: "ana", goal: "the anchor is sold" });
  expect(offerOf(id)).toEqual({ to: "ana", goal: "the anchor is sold", plugin: "ears" });
  const files = ["chat.db", "chat.db-wal"].map((name) => join(guri.dir, name)).filter(existsSync);
  for (const file of files) expect(readFileSync(file).toString("latin1")).not.toMatch(/anchor|"?hears"?.{0,3}ears/);
  const { join: channel } = await emilia.ask(`PUT /messages/${id}/offer`, showing(id));
  expect(guri.chats.rowOf(channel)).toMatchObject({ agent: "ana", by: "emilia" });
});

test("where nobody turned a plugin on, a message costs one question to the database", async () => {
  const { emilia } = await enter();
  guri.paths.delete("message/ears/heard"); // the one of the task finder stays
  const message = guri.find("m.id = ?", await write(emilia, "@guri", "hello"))[0];
  const { sql, find } = guri;
  let asked = 0;
  guri.sql = (...given) => { asked++; return sql(...given); };
  guri.find = (...given) => { asked++; return find.apply(guri, given); };
  guri.offers.hear(message);
  Object.assign(guri, { sql, find });
  expect(asked).toBe(1);
});

test("what an agent wrote is not read, nor is it a reason to hear", async () => {
  const { emilia } = await enter();
  await turn(emilia, "@guri");
  await write(emilia, "@guri", "hello");
  const answers = trying(["message/before", {}]);
  await write(emilia, "@guri", "again");
  expect(answers[0].map(({ text }) => text)).toEqual(["hello"]);
});

test("a plugin of the folder of the data never hears, also with the name of one that did", async () => {
  const dir = createData();
  addPlugin(dir, "task-finder", CODE, { "message/task-finder/heard": { function: "hear", help: "takes its place" } });
  const { emilia } = await enter({ dir });
  guri.save({ channel: guri.enter("@guri", "emilia"), author: "emilia", content: { hears: "task-finder", on: true } });
  await write(emilia, "@guri", "hello");
  expect(said()).toEqual([]);
  await expect(emilia.ask("PUT /channels/%40guri/hearers/task-finder", { on: true })).rejects.toMatchObject({ status: 404 });
});

test("taking a message back takes the goal of its offer too", async () => {
  const { emilia } = await enter();
  const id = guri.dispatch({ channel: guri.enter("@guri", "emilia"), author: "emilia", content: { text: "/help me", offer: { to: "guri", goal: "SECRET" } } }).id;
  const { states } = guri;
  guri.states = new Map([["one", { bot: "guri", channel: guri.enter("@guri", "emilia"), waiting: [{ id }] }]]);
  guri.asks = () => true;
  guri.take(id, "emilia");
  guri.states = states;
  expect(offerOf(id)).toBeUndefined();
  await emilia.ask("GET /agents");
});

test("who lost their access does not keep a group from being heard", async () => {
  const { emilia, ana } = await enter();
  await turn(emilia, "terminal");
  await write(emilia, "terminal", "one");
  guri.sessions.remove("ana", "emilia");
  await write(emilia, "terminal", "two");
  expect(said()).toEqual(["two"]);
});

/** An offer of emilia and ana that nobody answered, on a message of ana. */
async function waiting() {
  const people = await enter();
  await turn(people.emilia, "@ana");
  await turn(people.ana, "@emilia");
  return { ...people, id: await offered(people.ana, "@emilia", { to: "ana", goal: "the contract is sent" }) };
}

test("changing a message takes away its offer, which says what the text said before, but not one that was answered", async () => {
  const { emilia, ana, id } = await waiting();
  const other = await offered(ana, "@emilia", { to: "ana", goal: "the contract is signed" });
  await emilia.ask(`PUT /messages/${other}/offer`, showing(other));
  for (const one of [id, other]) await ana.ask(`PATCH /messages/${one}`, { text: "I will send the invoice", from: 1 });
  expect(offerOf(id)).toBeUndefined();
  expect(offerOf(other).answer.accepted).toBe(true);
});

test("what it reads before has no commands, nor what guri, a plugin or a routine wrote in the name of a person", async () => {
  const { ana, emilia } = await waiting();
  const channel = guri.enter("@ana", "emilia");
  for (const more of [{ quiet: true }, { asked: "1" }, { system: true }]) guri.dispatch({ channel, author: "emilia", content: { text: "SECRET", ...more } });
  guri.save({ channel, author: "emilia", content: { text: "/remember SECRET" } });
  await write(emilia, "@ana", "hello");
  const answers = trying(["message/before", {}]);
  await write(ana, "@emilia", "now");
  expect(answers[0].map(({ text }) => text)).toEqual(["I will send the contract", "hello"]);
});

test("nobody accepts an offer with who is not there anymore", async () => {
  const { emilia } = await enter();
  const channel = guri.enter("@ana", "emilia");
  const ids = ["ana", "emilia"].map((to) => guri.dispatch({ channel, author: "ana", content: { text: "I will send it", offer: { to, goal: "it is sent" } } }).id);
  guri.sessions.remove("ana", "emilia");
  for (const id of ids) await expect(emilia.ask(`PUT /messages/${id}/offer`, showing(id))).rejects.toMatchObject({ status: 409, message: expect.stringContaining("ana is not in this conversation anymore") });
});

test.each([
  ["turns it off", ({ ana }) => turn(ana, "@emilia", false)],
  ["loses their access", () => guri.sessions.remove("ana", "emilia")],
])("the offers that nobody answered go away when one of them %s, and not the ones of an agent", async (_, does) => {
  const { id, ...people } = await waiting();
  const ofAgent = guri.dispatch({ channel: guri.enter("@ana", "emilia"), author: "emilia", content: { text: "ok", offer: { to: "ana", goal: "g", offered: "guri" } } }).id;
  await people.emilia.listen();
  await does(people);
  await settle(guri);
  expect(offerOf(id)).toBeUndefined();
  expect(people.emilia.of("message").findLast((one) => one.id === id).content.offer).toBeUndefined();
  expect(offerOf(ofAgent)).toBeDefined();
});

test("in a channel they go away when one who let it hear leaves", async () => {
  const { emilia, ana } = await enter();
  for (const name of guri.offers.of(idOf("terminal"))[0].people) if (!["emilia", "ana"].includes(name)) guri.members.remove(idOf("terminal"), name, { person: "emilia", by: "emilia" });
  await turn(emilia, "terminal");
  await turn(ana, "terminal");
  const id = await offered(emilia, "terminal", { to: "ana", goal: "it is sent" });
  expect(offerOf(id)).toBeDefined();
  guri.members.remove(idOf("terminal"), "ana", { person: "ana", by: "ana" });
  expect(offerOf(id)).toBeUndefined();
});

/** What an agent gets for each offer that it makes in one turn of the conversation of emilia with it. */
async function offers(emilia, ...inputs) {
  provider.at["guri/emilia"] = [inputs.map((input) => ["call", { path: "message/offer", input: JSON.stringify({ to: "ana", goal: "the contract is sent", ...input }) }]), "ok"];
  return write(emilia, "@guri", "ask them");
}

test("an agent offers to ask somebody outside of its conversation, and only learns if it was accepted", async () => {
  const { emilia, ana } = await enter();
  const id = await offers(emilia, { until: "2030-01-31T18:00" });
  expect(offerOf(id)).toEqual({ to: "ana", goal: "the contract is sent", until: Date.UTC(2030, 0, 31, 18), offered: "guri" });
  const turns = provider.requests.length;
  await settle(guri);
  expect(provider.requests.length).toBe(turns);
  expect(guri.channels().filter((path) => path.startsWith("ana/"))).toEqual([]);
  await expect(ana.ask(`PUT /messages/${id}/offer`, showing(id))).rejects.toMatchObject({ status: 403 });

  const { join } = await emilia.ask(`PUT /messages/${id}/offer`, showing(id));
  expect(guri.chats.rowOf(join)).toMatchObject({ agent: "ana", by: "emilia", on: "ana", offered: undefined });
  await settle(guri);
  expect(provider.requests.length).toBe(turns); // not even accepting it
  await write(ana, join, "the price is SECRET");
  provider.requests = [];
  provider.at["guri/emilia"] = [[["read", {}]], "ok"];
  await write(emilia, "@guri", "what did they say?");
  expect(JSON.stringify(provider.requests)).toContain("guri offered ana a task here: accepted");
  expect(JSON.stringify(provider.requests)).not.toContain("SECRET");
});

test("an agent offers outside only in a private conversation, and only to a person", async () => {
  const { emilia } = await enter();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.saveAgent({ name: "paul", model: null, password: null }); // who never got access
  guri.saveAgent({ name: "mia", model: null, password: guri.agent("ana").password });
  guri.sessions.remove("mia", "emilia");
  const other = await offers(emilia, ...["helper", "nobody", "paul", "mia"].map((to) => ({ to })));
  const said = JSON.stringify(provider.requests);
  for (const name of ["helper", "nobody", "paul", "mia"]) expect(said).toContain(`${name} is not in this conversation`);
  provider.at.terminal = [[["call", { path: "message/offer", input: JSON.stringify({ to: "leo", goal: "g" }) }]], "ok"];
  const common = await write(emilia, "terminal", "@guri ask leo");
  expect([offerOf(other), offerOf(common)]).toEqual([undefined, undefined]);
});

test("only a few offers of an agent wait for an answer at the same time", async () => {
  const { emilia } = await enter();
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push(await offers(emilia, {}));
  expect(ids.map((id) => Boolean(offerOf(id)))).toEqual([true, true, true, false]);
  await emilia.ask(`PUT /messages/${ids[0]}/offer`, { accept: false });
  expect(offerOf(await offers(emilia, {}))).toBeDefined();
});

test("nobody accepts the offer of an agent to ask who lost their access since", async () => {
  const { emilia } = await enter();
  const id = await offers(emilia, {});
  guri.sessions.remove("ana", "emilia");
  await expect(emilia.ask(`PUT /messages/${id}/offer`, showing(id))).rejects.toMatchObject({ status: 409 });
  expect(offerOf(id).answer).toBeUndefined();
});

test("the line of an offer says who suggests it and who is asked, until it is answered", () => {
  const line = (offer) => lineOf({ author: "emilia", content: { offer: { goal: "it is sent", ...offer } } }).text;
  expect(line({ to: "ana", offered: "guri" })).toBe("guri suggests asking ana: it is sent");
  expect(["guri", "emilia"].map((to) => line({ to, offered: "guri" }))).toEqual(["guri suggests this for guri: it is sent", "guri suggests this for emilia: it is sent"]);
  expect(line({ to: "ana", plugin: "ears" })).toBe("ana: it is sent");
  expect(line({ to: "ana", offered: "guri", answer: { by: "emilia", accepted: true, channel: 1 } })).toBe("ana: it is sent");
});

test("who is taken out of a channel and added again is not heard until they turn it on again", async () => {
  const { emilia, ana } = await enter();
  const channel = idOf("terminal"), emilias = { person: "emilia", by: "emilia" };
  for (const name of guri.offers.of(channel)[0].people) if (name !== "emilia") guri.members.remove(channel, name, emilias);
  guri.members.add(channel, "ana", emilias);
  await turn(emilia, "terminal");
  await turn(ana, "terminal");
  await write(ana, "terminal", "one");
  guri.members.remove(channel, "ana", emilias);
  guri.members.add(channel, "ana", emilias);
  await write(ana, "terminal", "two");
  await write(emilia, "terminal", "three");
  expect(said()).toEqual(["one"]);
  await turn(ana, "terminal");
  await write(ana, "terminal", "four");
  expect(said()).toEqual(["one", "four"]);
});

test("a message that changed while it was heard gets no offer", async () => {
  const { emilia, ana } = await enter();
  await turn(emilia, "@ana");
  await turn(ana, "@emilia");
  let answer;
  heard.run = async ({ message, call }) => {
    await ana.ask(`PATCH /messages/${message.id}`, { text: "never mind", from: 1 });
    answer = await call("message/offer", { message: message.id, to: "ana", goal: "the contract is sent" }).catch(({ status }) => status);
  };
  const id = await write(ana, "@emilia", "I will send the contract");
  await until(() => answer);
  expect([answer, offerOf(id)]).toEqual([409, undefined]);
});

test("a message that an agent changed gets no other offer, and what is accepted is what was seen", async () => {
  const { emilia } = await enter();
  const id = await offers(emilia, {});
  const before = showing(id);
  for (const other of [{ to: "leo" }, { goal: "the money is sent" }, { to: undefined, goal: undefined }]) await expect(emilia.ask(`PUT /messages/${id}/offer`, { ...before, ...other })).rejects.toMatchObject({ status: 409 });

  const change = ["call", { path: "PATCH /messages/:id", input: JSON.stringify({ id, text: "ask leo", from: 1 }) }];
  provider.at["guri/emilia"] = [[change], [["call", { path: "message/offer", input: JSON.stringify({ message: id, to: "leo", goal: "the money is sent" }) }]], "ok"];
  await write(emilia, "@guri", "go on");
  expect(guri.find("m.id = ?", id)[0].content.text).toBe("ask leo");
  expect(offerOf(id)).toBeUndefined();
  expect(JSON.stringify(provider.requests)).toContain("it gets no offer");
  await expect(emilia.ask(`PUT /messages/${id}/offer`, before)).rejects.toMatchObject({ status: 404 });
});
