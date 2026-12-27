/** The chats between two people, where one of them is in charge. */
import { afterEach, expect, setSystemTime, test } from "bun:test";
import { seenBy } from "../../src/rows.js";
import { addPlugin, chatWith, client, close, createData, createGateway, createGuri, provider, settle } from "../setup.js";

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
  move("in progress", "emilia");
  guri.send("ok", { channel: id, author: "ana" });
  expect(stateNow()).toEqual(["todo", "ana", "in progress"]);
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
  let shown = 0;
  const { onChange } = guri;
  guri.onChange = (...given) => { shown++; return onChange.call(guri, ...given); };
  setSystemTime(new Date("2030-01-01T09:00Z"));
  guri.chats.wake();
  guri.chats.wake();
  expect([shown, ...stateNow()]).toEqual([1, "todo", "ana", "to do"]);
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
