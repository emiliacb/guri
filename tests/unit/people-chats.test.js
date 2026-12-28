/** The chats between two people, where one of them is in charge. */
import { afterEach, expect, setSystemTime, test } from "bun:test";
import { seenBy } from "../../src/rows.js";
import { addPlugin, chatWith, client, close, createData, createGateway, createGuri, provider, settle, until } from "../setup.js";

const PATH = "ana/emilia/contract";
const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
let guri;
afterEach(() => { setSystemTime(); close(guri); });

/** With helper, another bot, in #terminal. */
function create() {
  guri = createGuri();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.saveConfig(guri.config = { ...guri.config, defaults: { ...guri.config.defaults, bots: ["guri", "helper"] } });
}
const start = (more) => guri.chats.start(PATH, "emilia", "the contract is sent", { text: "send the contract", from: guri.channelId("terminal"), to: "ana", ...more });
const progress = (person = "emilia") => seenBy(guri, person).rows.channel.find(({ path }) => path === PATH)?.progress;
const textsIn = (path) => guri.find("c.path = ? AND m.content ->> '$.text' IS NOT NULL", path).map(({ content }) => content.text);
async function says(bot, ...tools) {
  provider.at.terminal = [tools, "ok"];
  guri.send(`@${bot} go`, { channel: "terminal", author: "emilia" });
  await settle(guri);
}

test("the person who was asked is in charge, and no bot starts", async () => {
  create();
  const id = start();
  await settle(guri);
  expect(guri.chats.has(id)).toBe(true);
  expect([progress().agent, progress("ana").agent, progress().by]).toEqual(["ana", "ana", "emilia"]);
  expect(provider.requests).toEqual([]);
});

test("no bot reads or writes in a chat of two people, and the one that offered it only writes", async () => {
  create();
  const id = start({ offered: "helper" });
  guri.send("the price is SECRET", { channel: id, author: "ana" });
  const tries = [call("POST /messages", { channel: id, text: "from a bot" }), ["read", { channel: PATH }], ["read", { q: "secret" }], call("GET /channels", {}), call("GET /config", {}), call("GET /channels/:channel/log", { channel: id }), call("PATCH /channels/:channel", { channel: id, status: "done" }), chatWith({ agent: "guri", name: "after", goal: "g", text: "t", waits: [id] })];

  await says("guri", ...tries);
  expect(textsIn(PATH)).toEqual(["send the contract", "the price is SECRET"]);
  expect(guri.exists("guri/emilia/after")).toBe(false);
  await says("helper", ...tries.slice(0, -1));
  expect(textsIn(PATH)).toEqual(["send the contract", "the price is SECRET", "from a bot"]);
  expect(JSON.stringify(provider.requests)).not.toContain("SECRET");
  expect(progress().state).not.toBe("done");
});

/** Somebody ends it, as the paths do. */
const ends = (channel, author, end) => guri.dispatch({ channel, author, content: { text: "so it is", end } });
const stateNow = () => { const { state, on, column } = progress(); return [state, on, column]; };

test("only what somebody says of it changes how it is, and not what they write", () => {
  create();
  const id = start();
  const write = () => { for (const author of ["ana", "emilia"]) guri.send("ok", { channel: id, author }); };
  expect(stateNow()).toEqual(["todo", "ana", "to do"]);
  write();
  expect(stateNow()).toEqual(["todo", "ana", "to do"]);
  for (const [author, end, ...now] of [
    ["ana", { started: true }, "working", undefined, "in progress"],
    ["ana", { questions: [{ text: "which one?", options: [] }] }, "needs", "emilia", "blocked"],
    ["ana", { failed: "I have no pen" }, "needs", "emilia", "blocked"],
    ["ana", { until: Date.now() + 60_000 }, "waiting", undefined, "blocked"],
    ["emilia", { done: "sent" }, "done", undefined, "done"],
    ["emilia", { reopened: true }, "todo", "ana", "to do"],
  ]) {
    ends(id, author, end);
    write();
    expect(stateNow()).toEqual(now);
  }
  guri.chats.archive([id], "emilia");
  write();
  expect(stateNow()).toEqual(["archived", undefined, undefined]);
  ends(id, "emilia", { reopened: true });
  expect(stateNow()).toEqual(["todo", "ana", "to do"]);
});

test("a column that somebody chose stays until something happens, and only who is in charge starts with it", () => {
  create();
  const id = start();
  const move = (status, person) => guri.editChannel(id, { status }, person);
  expect(() => move("in progress", "emilia")).toThrow("only ana can say that they started");
  expect(stateNow()).toEqual(["todo", "ana", "to do"]);
  move("blocked", "emilia");
  guri.send("ok", { channel: id, author: "ana" });
  expect(stateNow()).toEqual(["todo", "ana", "blocked"]);
  move("in progress", "ana");
  expect(stateNow()).toEqual(["working", undefined, "in progress"]);
  move("done", "emilia");
  expect(stateNow()).toEqual(["done", undefined, "done"]);
  move("to do", "emilia");
  expect(stateNow()).toEqual(["todo", "ana", "to do"]);
});

test("when its time comes it is to do again", () => {
  create();
  setSystemTime(new Date("2030-01-01T08:00Z"));
  ends(start(), "ana", { until: Date.parse("2030-01-01T09:00Z") });
  guri.chats.wake();
  setSystemTime(new Date("2030-01-01T09:00Z"));
  guri.chats.wake();
  guri.chats.wake();
  expect(stateNow()).toEqual(["todo", "ana", "to do"]);
  expect(textsIn(PATH).filter((text) => text === "The time that ana waited for came.")).toHaveLength(1);
});

test("what is asked, done or refused, a question and a time that comes are told only to who they are for", async () => {
  create();
  guri.saveAgent({ name: "bea", model: null, password: null });
  const id = start();
  const say = (person, is, text, until) => guri.chats.move(id, person, { is, text, until });
  const told = (person) => guri.find("c.path = ?", PATH).map((message) => guri.attention.reasonFor(person, message) ?? "-").join(" ");
  say("ana", "started");
  say("ana", "asks", "which one?");
  say("ana", "failed", "I have no pen");
  say("ana", "waits", "", Date.now() + 1);
  await Bun.sleep(5);
  guri.chats.wake();
  expect(guri.attention.tell("ana", guri.lastId())).toBe("time");
  say("ana", "done", "👍");
  say("emilia", "reopened");
  say("emilia", "done");
  say("ana", "reopened");
  expect(told("ana")).toBe("asked - - - - time - asked done -");
  expect(told("emilia")).toBe("- - question refused - - done - - -");
  expect(told("bea")).toBe("- - - - - - - - - -");
  guri.attention.setLevel("ana", id, "nothing");
  expect(told("ana")).not.toMatch(/[a-z]/);
});

test("the time that a person says comes by itself, and what an agent left waiting for their chat starts when it is done", async () => {
  create();
  const id = start({ offered: "helper" });
  const says = (is, more) => guri.paths.get("POST /channels/:channel/progress").run({ channel: id, is, ...more }, { person: "ana" });
  setSystemTime(new Date("2030-01-01T08:59:59.900Z"));
  says("waits", { until: "2030-01-01T09:00" });
  setSystemTime(new Date("2030-01-01T09:00Z"));
  await until(() => textsIn(PATH).includes("The time that ana waited for came."));
  expect(stateNow()).toEqual(["todo", "ana", "to do"]);
  setSystemTime();

  provider.at.terminal = [[chatWith({ agent: "helper", name: "after", goal: "it is filed", text: "file it", waits: [id] })], "ok"];
  guri.send("@helper go", { channel: "terminal", author: "emilia" });
  await settle(guri);
  const after = guri.channelId("helper/emilia/after");
  expect(guri.chats.rowOf(after)).toMatchObject({ state: "todo", waits: [id] });
  says("done");
  await settle(guri);
  expect(guri.chats.rowOf(after).state).toBe("needs"); // its agent answered
});

test("in one with an agent the person is who has to act, only when it needs them", async () => {
  create();
  provider.at["guri/emilia/trip"] = [[call("chat/ask", { questions: ["when?"] })], "?"];
  const id = guri.create("@guri/trip", "emilia", "emilia", "the trip is booked");
  expect(guri.chats.rowOf(id).on).toBeUndefined();
  await settle(guri);
  expect(guri.chats.rowOf(id)).toMatchObject({ state: "needs", on: "emilia" });
});

test("what two people say in a chat never goes to a model, not even for a summary", async () => {
  const dir = createData();
  globalThis.askedForTests = [];
  addPlugin(dir, "claude", "export const answer = (request) => { globalThis.askedForTests.push(request); return { content: [{ type: 'text', text: 'a summary' }], stop: 'end_turn' }; };", {
    "provider/claude/ask": { function: "answer", help: "for the tests", models: ["sonnet", "haiku"] },
  });
  guri = createGateway(dir);
  const emilia = await client(guri).login("emilia");
  const id = start();
  ends(id, "ana", { done: "x".repeat(200) });
  guri.send("the price is SECRET", { channel: id, author: "ana" });
  const own = guri.create("@guri/trip", "emilia", "emilia", "the trip is booked");
  await settle(guri);
  await emilia.ask("GET /board");
  await settle(guri);

  const who = { person: "emilia", plugin: "board" };
  const read = await guri.paths.get("chat/read").run({ channels: [id, own] }, who);
  expect(read.map(({ channel }) => channel)).toEqual([own]);
  expect(() => guri.paths.get("chat/summary").run({ opening: guri.chats.openingOf(id).id, key: "k", text: "t" }, who)).toThrow("there is no chat like that");
  expect(globalThis.askedForTests.length).toBeGreaterThan(0);
  expect(JSON.stringify(globalThis.askedForTests)).not.toMatch(/SECRET|contract/);
});

/** With both of them in their screens. */
async function enter() {
  guri = createGateway(createData());
  return { emilia: await client(guri).login("emilia"), ana: await client(guri).login("ana") };
}

test("asking a person makes a chat of theirs, in their conversation and from a message of it", async () => {
  const { emilia, ana } = await enter();
  const { join } = await emilia.ask("POST /channels", { channel: "@ana/contract", goal: "the contract is sent" });
  expect(progress("ana")).toMatchObject({ agent: "ana", by: "emilia", state: "todo", on: "ana" });
  expect(guri.attention.reasonFor("ana", guri.chats.openingOf(join))).toBe("asked");

  const { id: quote } = await ana.ask("POST /messages", { channel: "@emilia", text: "and the keys?" });
  const thread = await ana.ask("POST /messages", { channel: "@emilia", text: "bring them", quote, thread: true });
  expect(guri.chats.rowOf(thread.join)).toMatchObject({ agent: "emilia", by: "ana", state: "todo", on: "emilia" });
  await settle(guri);
  expect(provider.requests).toEqual([]);
});

test("who promises something is in charge of it", async () => {
  const { emilia, ana } = await enter();
  const { join } = await ana.ask("POST /channels", { channel: "@emilia/contract", goal: "the contract is sent", mine: true });
  expect(guri.chats.rowOf(join)).toMatchObject({ agent: "ana", by: "ana", state: "todo", on: "ana" });
  const stepFor = async (who) => (await who.ask("GET /channels")).find(({ id }) => id === join).progress.step;
  expect([await stepFor(ana), await stepFor(emilia)]).toEqual(["Waiting for you", "Waiting for ana"]);
});

test("the search finds as needs what waits for who looks, and for the other one it is only waiting or to do", async () => {
  const { emilia, ana } = await enter();
  const { join } = await emilia.ask("POST /channels", { channel: "@ana/contract", goal: "the contract is sent" });
  const finds = async (who, is) => JSON.stringify(await who.ask(`GET /search?q=${encodeURIComponent(`contract is:${is}`)}`)).includes(`"channel":${join}`);
  const statesFor = async (who) => { const all = []; for (const is of ["needs", "todo", "waiting"]) if (await finds(who, is)) all.push(is); return all; };
  expect([await statesFor(ana), await statesFor(emilia)]).toEqual([["needs"], ["todo"]]);
  await ana.ask(`POST /channels/${join}/progress`, { is: "asks", text: "which contract?" });
  expect([await statesFor(ana), await statesFor(emilia)]).toEqual([["waiting"], ["needs"]]);
});

test("what somebody asks themselves is theirs, also from a message", async () => {
  const { emilia } = await enter();
  const { join } = await emilia.ask("POST /channels", { channel: "@emilia/taxes", goal: "the taxes are paid" });
  expect(guri.chats.rowOf(join)).toMatchObject({ agent: "emilia", by: "emilia", state: "todo", on: "emilia" });
  await emilia.ask(`POST /channels/${join}/progress`, { is: "done" });
  const { id: quote } = await emilia.ask("POST /messages", { channel: "@emilia", text: "buy bread" });
  const thread = await emilia.ask("POST /messages", { channel: "@emilia", text: "and milk", quote, thread: true });
  expect(guri.chats.rowOf(thread.join)).toMatchObject({ agent: "emilia", on: "emilia" });
});

test("who is in charge starts, asks, cannot and waits, and any of the two ends it", async () => {
  const { emilia, ana } = await enter();
  const channel = (await emilia.ask("POST /channels", { channel: "@ana/contract", goal: "the contract is sent" })).join;
  const says = (who, is, more) => who.ask(`POST /channels/${channel}/progress`, { is, ...more });
  const answers = (who, answer) => who.ask(`POST /channels/${channel}/answers`, { id: progress().needs?.id ?? 0, answers: [answer] });

  for (const is of ["started", "failed", "asks", "waits"]) await expect(says(emilia, is, { text: "x", until: "2090-01-01T09:00" })).rejects.toMatchObject({ status: 403 });
  await expect(says(ana, "constructor")).rejects.toMatchObject({ status: 400 });
  await expect(says(ana, "asks")).rejects.toMatchObject({ status: 400 });
  await expect(says(ana, "waits", { until: "tomorrow" })).rejects.toMatchObject({ status: 400 });
  await expect(says(ana, "reopened")).rejects.toMatchObject({ status: 409 });
  expect(stateNow()).toEqual(["todo", "ana", "to do"]);

  await says(ana, "started");
  expect(stateNow()).toEqual(["working", undefined, "in progress"]);
  await says(ana, "asks", { text: "which one?" });
  expect(progress()).toMatchObject({ state: "needs", on: "emilia", needs: { failed: false, text: "which one?" } });
  await expect(answers(ana, "the blue one")).rejects.toMatchObject({ status: 403 });
  await answers(emilia, "the blue one");
  expect(stateNow()).toEqual(["todo", "ana", "to do"]);
  await expect(answers(emilia, "again")).rejects.toMatchObject({ status: 409 });

  await says(ana, "failed", { text: "I have no pen" });
  expect(progress().needs.questions[0].options.map(({ title }) => title)).toEqual(["Ask again", "Archive it"]);
  await answers(emilia, "Ask again");
  expect(stateNow()).toEqual(["todo", "ana", "to do"]);
  await says(ana, "waits", { until: "2090-01-01T09:00" });
  expect(progress()).toMatchObject({ state: "waiting", until: Date.parse("2090-01-01T09:00Z") });

  await says(emilia, "done", { text: "it arrived" });
  expect(progress()).toMatchObject({ state: "done", result: "it arrived" });
  await expect(says(ana, "started")).rejects.toMatchObject({ status: 409 });
  await says(ana, "reopened");
  await says(ana, "failed", { text: "I cannot" });
  await answers(emilia, "Archive it");
  expect(progress().state).toBe("archived");
});

test("nobody else sees nor moves it, and the one of an agent is not moved so", async () => {
  const { emilia, ana } = await enter();
  const { join } = await emilia.ask("POST /channels", { channel: "@ana/contract", goal: "the contract is sent" });
  guri.saveAgent({ name: "bea", model: null, password: null });
  await expect(client(guri).ask(`POST /channels/${join}/progress`, { is: "done" })).rejects.toMatchObject({ status: 401 });
  expect(() => guri.paths.get("POST /channels/:channel/progress").run({ channel: join, is: "done" }, { person: "bea" })).toThrow("is private");
  const { join: own } = await ana.ask("POST /channels", { channel: "@guri/trip", goal: "the trip is booked" });
  await settle(guri);
  await expect(ana.ask(`POST /channels/${own}/progress`, { is: "done" })).rejects.toMatchObject({ status: 400 });
  expect(progress().state).toBe("todo");
});

test("an agent asks nothing of a person by itself", async () => {
  create();
  await says("guri", call("POST /channels", { channel: "@ana/contract", goal: "the contract is sent", text: "send it" }));
  expect(guri.exists(PATH)).toBe(false);
  expect(JSON.stringify(provider.requests)).toContain("only a person asks something of another one");
});
