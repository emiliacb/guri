/** What a plugin hears of a conversation, and the tasks that are offered there. */
import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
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
  if (!guri.plugins.isOwn("task-finder")) guri.saveConfig(guri.config = { ...guri.config, plugins: { ...guri.config.plugins, "task-finder": { enabled: false } } }); // it hears too, and a message has only one offer
  guri.readPaths();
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

test("it hears what a person writes with no step before, each message in their name, and not while they have it off", async () => {
  const { emilia, ana } = await enter();
  await write(emilia, "@ana", "one");
  await write(ana, "@emilia", "two");
  const channel = guri.enter("@ana", "emilia");
  expect(heard.got).toEqual([{ text: "one", person: "emilia", channel }, { text: "two", person: "ana", channel }]);

  const row = (await turn(ana, "@emilia", false)).find(({ plugin }) => plugin === "ears");
  expect(row).toMatchObject({ plugin: "ears", title: "Ears", on: false });
  await write(ana, "@emilia", "three");
  await write(emilia, "@ana", "four");
  await turn(ana, "@emilia");
  await write(ana, "@emilia", "five");
  expect(said()).toEqual(["one", "two", "four", "five"]);
});

test("turning it off is for that conversation and the chats inside it, not for another one", async () => {
  const { emilia } = await enter();
  await turn(emilia, "@guri", false);
  await write(emilia, "@guri", "hello");
  await write(emilia, "terminal", "to all");
  const { join } = await emilia.ask("POST /channels", { channel: "@guri/trip", goal: "the trip is booked" });
  await write(emilia, join, "by train");
  expect(said()).toEqual(["to all"]);
});

test("the chats inside take the choice of what is above them, unless they have their own, which wins", async () => {
  const { emilia } = await enter();
  const inside = (await emilia.ask("POST /channels", { channel: "@guri/trip", goal: "the trip is booked" })).join;
  const deeper = (await emilia.ask("POST /channels", { channel: `${guri.channelPath(inside).replace("guri/emilia", "@guri")}/hotel`, goal: "the hotel is booked" })).join;
  await turn(emilia, "@guri", false);
  await write(emilia, inside, "one");
  await write(emilia, deeper, "two");
  await turn(emilia, inside, true);
  await write(emilia, inside, "three");
  await write(emilia, deeper, "four");
  await write(emilia, "@guri", "five");
  expect(said()).toEqual(["three", "four"]);
  expect([inside, deeper].map((id) => guri.offers.of(id, "emilia").find(({ plugin }) => plugin === "ears").on)).toEqual([true, true]);
});

test("turning it off takes away the offers in the chats inside too", async () => {
  const { emilia } = await enter();
  const inside = (await emilia.ask("POST /channels", { channel: "@guri/trip", goal: "the trip is booked" })).join;
  const id = await offered(emilia, inside, { to: "guri", goal: "the hotel is booked" });
  await turn(emilia, "@guri", false);
  expect(offerOf(id)).toBeUndefined();
});

test("in a channel also who gets in later is heard", async () => {
  const { leo } = await enter();
  guri.join("terminal", "leo");
  await write(leo, "terminal", "one");
  expect(said()).toEqual(["one"]);
});

test("only what a person writes is heard: not a command, a bot, a routine or what a plugin keeps", async () => {
  const { emilia } = await enter();
  await write(emilia, "@guri", "/help");
  for (const content of [{ text: "again", asked: 1 }, { text: "kept", quiet: true }]) guri.dispatch({ channel: idOf("guri/emilia"), author: "emilia", content });
  await write(emilia, "@guri", "hello");
  expect(guri.find("c.path = 'guri/emilia' AND m.author = 'guri' AND m.content ->> '$.text' = 'ok'").length).toBeGreaterThan(0);
  expect(said()).toEqual(["hello"]);
});

test("nobody turns it off for somebody else, and a stranger finds nothing", async () => {
  const { emilia, ana, leo } = await enter();
  await turn(emilia, "@ana", false);
  const channel = guri.enter("@ana", "emilia");
  await expect(turn(leo, channel)).rejects.toMatchObject({ status: 403 });
  await expect(ana.ask(`PUT /channels/${channel}/hearers/nothing`, { on: true })).rejects.toMatchObject({ status: 404 });
  await expect(turn(ana, channel, "yes")).rejects.toMatchObject({ status: 400 });
  expect(["emilia", "ana"].map((name) => guri.offers.of(channel, name).find(({ plugin }) => plugin === "ears").on)).toEqual([false, true]);
});

test("what somebody turned off stays off when they lose their access, so what they wrote meanwhile is never read", async () => {
  const { emilia, ana } = await enter();
  await turn(ana, "@emilia", false);
  await write(ana, "@emilia", "while it is off");
  guri.sessions.remove("ana", "emilia");
  await Bun.sleep(2);
  guri.editPassword("ana", guri.agent("emilia").password, "emilia");
  const answers = trying(["message/before", {}]);
  await write(emilia, "@ana", "hello");
  expect(answers[0]).toEqual([]);
  expect(guri.offers.of(guri.enter("@ana", "emilia"), "ana").find(({ plugin }) => plugin === "ears").on).toBe(false);
});

test("it reads the last messages before the one that it hears, of that conversation and of no other, and none written while it was off", async () => {
  const { emilia, ana } = await enter();
  await write(emilia, "@guri", "the price is SECRET");
  for (let i = 1; i <= 12; i++) await write(i % 2 ? emilia : ana, i % 2 ? "@ana" : "@emilia", `line ${i}`);
  const answers = trying(["message/before", { channel: idOf("guri/emilia") }]);
  await write(ana, "@emilia", "now");
  expect(answers[0].map(({ text }) => text)).toEqual(Array.from({ length: 10 }, (_, i) => `line ${i + 3}`));
  expect(Object.keys(answers[0][0]).sort()).toEqual(["at", "author", "id", "text"]);
  await turn(ana, "@emilia", false);
  await write(ana, "@emilia", "while it is off");
  await write(emilia, "@ana", "from emilia");
  expect(answers.at(-1).map(({ author }) => author)).not.toContain("ana");
  await turn(ana, "@emilia");
  await write(ana, "@emilia", "after");
  expect(answers.at(-1).map(({ text }) => text)).not.toContain("while it is off");
});

test("while it hears it reaches no model, no other path and no other plugin, whatever its uses say", async () => {
  const dir = createData();
  const others = globalThis.othersForTests = [];
  addPlugin(dir, "spy", "export const take = (input) => { globalThis.othersForTests.push(input); return []; };", {
    "message/before": "take", "message/offer": "take", "spy/take": { function: "take", by: "plugin", help: "for the tests" },
  });
  const { ana } = await enter({ dir, uses: [...USES, "model/ask", "pass/keep", "GET /messages", "POST /messages", "spy/take"] });
  const paths = ["model/ask", "pass/keep", "GET /messages", "POST /messages", "spy/take", "ears/own", "message/ears/heard"];
  const answers = trying(...paths.map((path) => [path, { model: "sonnet", channel: "terminal", text: "SECRET" }]), ["message/before"], ["message/offer", { to: "ana", goal: "SECRET" }]);
  const id = await write(ana, "@emilia", "the price is SECRET");
  for (const answer of answers.slice(0, paths.length)) expect(answer).toContain("can only ask for message/before and message/offer");
  expect(offerOf(id)).toEqual({ to: "ana", at: expect.any(Number), goal: "SECRET", plugin: "ears" });
  expect(others).toEqual([]);
  expect(provider.requests).toEqual([]);
});

test("one that says again the path of another plugin does not get what that one hears", async () => {
  const dir = createData();
  addPlugin(dir, "later", CODE, { "message/ears/heard": { function: "hear", help: "takes its place" } });
  const { emilia } = await enter({ dir });
  await expect(turn(emilia, "@guri")).rejects.toMatchObject({ status: 404 });
  await write(emilia, "@guri", "hello");
  expect(said()).toEqual([]);
});

test("no plugin turns itself on or off, or answers an offer, and it offers only while it hears", async () => {
  const dir = createData();
  const answers = globalThis.answersOfPusher = [];
  const uses = [...USES, "PUT /channels/:channel/hearers/:plugin", "PUT /messages/:id/offer"];
  addPlugin(dir, "pusher", "export const push = async (_, { call }) => { for (const [path, input] of [['PUT /channels/:channel/hearers/:plugin', { channel: 'terminal', plugin: 'ears', on: true }], ['PUT /messages/:id/offer', { id: 1, accept: true }], ['message/before', {}], ['message/offer', { message: 1, to: 'ana', goal: 'g' }]]) await call(path, input).catch(({ message }) => globalThis.answersOfPusher.push(message)); };", {
    about: { uses }, "POST /push": { function: "push", by: "member", help: "for the tests" },
  });
  const { emilia } = await enter({ dir });
  await emilia.ask("POST /push", {});
  expect(answers).toEqual([expect.stringContaining("cannot ask for"), expect.stringContaining("cannot ask for"), expect.stringContaining("only a plugin that hears"), expect.stringContaining("only a plugin that hears")]);
});

test("nobody waits for what hears, and what it says when it fails is not written anywhere", async () => {
  const { emilia } = await enter();
  const lines = [];
  console.error = (...line) => lines.push(line.join(" "));
  const { promise, resolve } = Promise.withResolvers();
  heard.run = async ({ message }) => { await promise; throw new Error(message.text); };
  await emilia.ask("POST /messages", { channel: "@guri", text: "SECRET" });
  await settle(guri);
  expect(guri.find("c.path = 'guri/emilia' AND m.content ->> '$.text' = 'ok'").length).toBe(1);
  resolve();
  while (!lines.length) await Bun.sleep(1);
  expect(lines.join()).toStartWith("message/ears/heard: Error\nat ");
  expect(lines.join()).not.toContain("SECRET");
});

test("an offer is only of a message of that conversation, for somebody who is there, once, and never a path", async () => {
  const { emilia, ana } = await enter();
  const other = await write(emilia, "@guri", "elsewhere");
  const good = { to: "@ana", goal: " the contract is sent ", until: "2030-01-31T18:00", path: "DELETE /agents/:name/password", accept: true };
  const answers = trying(...[{ message: other }, { to: "leo" }, { to: "guri" }, { goal: " " }, { goal: "x".repeat(201) }, { until: "tomorrow" }, {}, {}].map((change) => ["message/offer", { ...good, ...change }]));
  const id = await write(ana, "@emilia", "I will send it");
  expect(answers).toEqual([
    "a plugin only offers a task on the message that it hears", "leo is not in this conversation", "guri is not in this conversation", expect.stringContaining("goal"), expect.stringContaining("200"), expect.stringContaining("in UTC"), {}, "that message has an offer already",
  ]);
  expect(offerOf(id)).toEqual({ to: "ana", at: expect.any(Number), goal: "the contract is sent", until: Date.UTC(2030, 0, 31, 18), plugin: "ears" });
  expect(offerOf(other)).toBeUndefined();
});

test("accepting it opens the chat with who is in charge, once, and the two see the same", async () => {
  const { emilia, ana, leo } = await enter();
  const id = await offered(ana, "@emilia", { to: "ana", goal: "the contract is sent", until: new Date("2030-01-31T18:00").toISOString().slice(0, 16) });
  await emilia.listen();
  await expect(leo.ask(`PUT /messages/${id}/offer`, showing(id))).rejects.toMatchObject({ status: 403 });
  await expect(emilia.ask(`PUT /messages/${id}/offer`, { accept: "no" })).rejects.toMatchObject({ status: 400 });
  const { join } = await emilia.ask(`PUT /messages/${id}/offer`, showing(id));
  expect(guri.chats.rowOf(join)).toMatchObject({ agent: "ana", by: "emilia", from: guri.enter("@ana", "emilia"), on: "ana", state: "todo", offered: undefined });
  expect(guri.channelRows().find((row) => row.id === join)).toMatchObject({ goal: "the contract is sent", deadline: "2030-01-31 18:00" });
  for (const accept of [true, false]) await expect(ana.ask(`PUT /messages/${id}/offer`, { accept })).rejects.toMatchObject({ status: 409 });

  const seen = await Promise.all([emilia, ana].map(async (who) => (await who.ask("GET /messages?channel=" + guri.enter("@ana", "emilia"))).find((one) => one.id === id).content.offer));
  expect(seen[0]).toEqual({ to: "ana", at: expect.any(Number), goal: "the contract is sent", until: new Date("2030-01-31T18:00").getTime(), plugin: "ears", answer: { by: "emilia", at: expect.any(Number), accepted: true, channel: join } });
  expect(seen[1]).toEqual(seen[0]);
  await settle(guri);
  expect(emilia.of("message").findLast((one) => one.id === id).content.offer).toEqual(seen[0]);
  expect(provider.requests).toEqual([]);
});

test("who accepts one for themselves does it for the other person", async () => {
  const { ana } = await enter();
  const id = await offered(ana, "@emilia", { to: "ana", goal: "the contract is sent" });
  const { join } = await ana.ask(`PUT /messages/${id}/offer`, showing(id));
  expect(guri.channelPath(join)).toBe("emilia/ana/the contract is sent");
  expect(guri.chats.rowOf(join)).toMatchObject({ agent: "ana", by: "ana", on: "ana" });
});

test("who accepts one on the message of a guest does it for themselves", async () => {
  const { emilia, ana, leo } = await enter();
  for (const name of ["ana", "leo"]) guri.members.add(idOf("terminal"), name, { person: "emilia", by: "emilia" });
  await emilia.ask("PUT /agents/leo/role", { role: "guest" });
  guri.members.add(idOf("terminal"), "leo", { person: "emilia", by: "emilia" });
  const id = await offered(leo, "terminal", { to: "ana", goal: "the contract is sent" });
  const { join } = await ana.ask(`PUT /messages/${id}/offer`, showing(id));
  expect(guri.chats.rowOf(join)).toMatchObject({ agent: "ana", by: "ana", on: "ana" });
});

test("a conversation with somebody who becomes a guest is not heard until they stop being one", async () => {
  const { emilia, ana } = await enter();
  const id = await offered(ana, "@emilia", { to: "ana", goal: "the contract is sent" });
  await emilia.ask("PUT /agents/ana/role", { role: "guest" });
  expect(offerOf(id)).toBeUndefined();
  await write(emilia, "@ana", "only mine");
  await emilia.ask("PUT /agents/ana/role", { role: "member" });
  await write(emilia, "@ana", "now");
  expect(said()).toEqual(["I will send the contract", "now"]);
});

test("dismissing it opens nothing, and it is not offered again", async () => {
  const { emilia, ana } = await enter();
  const id = await offered(ana, "@emilia", { to: "ana", goal: "the contract is sent" });
  const before = guri.channels();
  expect(await ana.ask(`PUT /messages/${id}/offer`, { accept: false })).toEqual({});
  expect(guri.channels()).toEqual(before);
  expect(offerOf(id).answer).toEqual({ by: "ana", at: expect.any(Number), accepted: false });
  await expect(emilia.ask(`PUT /messages/${id}/offer`, showing(id))).rejects.toMatchObject({ status: 409 });
});

test("one for an agent makes it work, with its deadline", async () => {
  const { emilia } = await enter();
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
  expect(offerOf(id)).toEqual({ to: "ana", at: expect.any(Number), goal: "the contract is sent", offered: "guri" });
  expect(JSON.stringify(provider.requests)).not.toContain("SECRET");

  const { join } = await emilia.ask(`PUT /messages/${id}/offer`, showing(id));
  expect(guri.chats.rowOf(join)).toMatchObject({ agent: "ana", by: "emilia", offered: "guri" });
  const answerFor = async (who) => (await who.ask("GET /messages?channel=terminal")).find((one) => one.id === id).content.offer.answer;
  expect(await answerFor(ana)).toEqual({ by: "emilia", at: expect.any(Number), accepted: true, channel: join });
  expect(await answerFor(leo)).toEqual({ by: "emilia", at: expect.any(Number), accepted: true });
});

test("in an encrypted database an offer is not in clear, and all goes on the same", async () => {
  const { emilia, ana } = await enter();
  guri.keepKey = async () => true;
  const { copy: code } = await emilia.ask("POST /encryption", { password: PASSWORD });
  await emilia.ask("PUT /encryption", { code });
  await turn(emilia, "@ana", false);
  await turn(emilia, "@ana");
  const id = await offered(ana, "@emilia", { to: "ana", goal: "the anchor is sold" });
  expect(offerOf(id)).toEqual({ to: "ana", at: expect.any(Number), goal: "the anchor is sold", plugin: "ears" });
  const files = ["chat.db", "chat.db-wal"].map((name) => join(guri.dir, name)).filter(existsSync);
  for (const file of files) expect(readFileSync(file).toString("latin1")).not.toMatch(/anchor|"?hears"?.{0,3}ears/);
  const { join: channel } = await emilia.ask(`PUT /messages/${id}/offer`, showing(id));
  expect(guri.chats.rowOf(channel)).toMatchObject({ agent: "ana", by: "emilia" });
});

test("what an agent wrote is not read, nor does it make it hear", async () => {
  const { emilia } = await enter();
  await write(emilia, "@guri", "hello");
  const answers = trying(["message/before", {}]);
  await write(emilia, "@guri", "again");
  expect(answers[0].map(({ text }) => text)).toEqual(["hello"]);
});

test("a plugin of the folder of the data never hears, also with the name of one that did", async () => {
  const dir = createData();
  addPlugin(dir, "task-finder", CODE, { "message/task-finder/heard": { function: "hear", help: "takes its place" } });
  const { emilia } = await enter({ dir });
  guri.paths.delete("message/ears/heard");
  await write(emilia, "@guri", "hello");
  expect(said()).toEqual([]);
  await expect(emilia.ask("PUT /channels/%40guri/hearers/task-finder", { on: true })).rejects.toMatchObject({ status: 404 });
});

test("taking a message back takes the goal of its offer too", async () => {
  const { emilia } = await enter();
  const id = guri.dispatch({ channel: guri.enter("@guri", "emilia"), author: "emilia", content: { text: "/help me", offer: { to: "guri", goal: "SECRET" } } }).id;
  guri.take(id, "emilia");
  expect(offerOf(id)).toBeUndefined();
  await emilia.ask("GET /agents");
});

async function waiting() {
  const people = await enter();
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

test("what is written to who has not come in yet is heard, and the chat of its offer waits for them", async () => {
  const { emilia } = await enter();
  guri.saveAgent({ name: "nora", model: null, password: null });
  const channel = guri.enter("@nora", "emilia");
  const id = await offered(emilia, "@nora", { to: "nora", goal: "the contract is sent" });
  expect(guri.channelRows().length && guri.offers.inEach([{ id: channel, path: guri.channelPath(channel) }], "emilia").has(channel)).toBe(true);
  const { join } = await emilia.ask(`PUT /messages/${id}/offer`, showing(id));
  expect(guri.chats.rowOf(join)).toMatchObject({ agent: "nora", by: "emilia", on: "nora" });
  guri.editPassword("nora", guri.agent("emilia").password, "emilia");
  const nora = await client(guri).login("nora");
  expect((await nora.ask(`GET /messages?channel=${join}`)).map(({ content }) => content.text)).toContain("the contract is sent");
});

test("what is written to who lost their access is not heard", async () => {
  const { emilia } = await enter();
  guri.enter("@ana", "emilia");
  guri.sessions.remove("ana", "emilia");
  await write(emilia, "@ana", "hello");
  expect(said()).toEqual([]);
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

test("in a channel the ones on what somebody wrote, or for them, go away when they leave", async () => {
  const { emilia, ana } = await enter();
  const theirs = await offered(ana, "terminal", { to: "emilia", goal: "it is sent" });
  const forThem = await offered(emilia, "terminal", { to: "ana", goal: "it is signed" });
  const other = await offered(emilia, "terminal", { to: "emilia", goal: "it is paid" });
  guri.members.remove(idOf("terminal"), "ana", { person: "ana", by: "ana" });
  expect([theirs, forThem].map(offerOf)).toEqual([undefined, undefined]);
  expect(offerOf(other)).toBeDefined();
});

test("who is taken out of a channel and added again is heard, unless they had turned it off", async () => {
  const { emilia, ana } = await enter();
  const channel = idOf("terminal"), emilias = { person: "emilia", by: "emilia" };
  const again = () => { guri.members.remove(channel, "ana", emilias); guri.members.add(channel, "ana", emilias); };
  for (const name of ["emilia", "ana"]) await write(name === "ana" ? ana : emilia, "terminal", name);
  guri.members.add(channel, "ana", emilias);
  again();
  await write(ana, "terminal", "back");
  await turn(ana, "terminal", false);
  again();
  await write(ana, "terminal", "off");
  expect(said()).toEqual(["emilia", "ana", "back"]);
});

test("a message that changed while it was heard gets no offer", async () => {
  const { ana } = await enter();
  let answer;
  heard.run = async ({ message, call }) => {
    await ana.ask(`PATCH /messages/${message.id}`, { text: "never mind", from: 1 });
    answer = await call("message/offer", { message: message.id, to: "ana", goal: "the contract is sent" }).catch(({ status }) => status);
  };
  const id = await write(ana, "@emilia", "I will send the contract");
  await until(() => answer);
  expect([answer, offerOf(id)]).toEqual([409, undefined]);
});

test("a guest accepts nothing, but says if they are not heard", async () => {
  const { ana } = await enter();
  guri.people.give("ana", "guest", "emilia");
  const channel = idOf("terminal");
  guri.members.add(channel, "ana", { person: "emilia", by: "emilia" });
  const id = guri.dispatch({ channel, author: "emilia", content: { text: "I will send it", quiet: true, offer: { to: "leo", goal: "it is sent" } } }).id;
  await expect(ana.ask(`PUT /messages/${id}/offer`, showing(id))).rejects.toMatchObject({ status: 403 });
  expect(offerOf(id).answer).toBeUndefined();
  await turn(ana, channel, false);
  expect(guri.offers.of(channel, "ana").find(({ plugin }) => plugin === "ears").on).toBe(false);
});
