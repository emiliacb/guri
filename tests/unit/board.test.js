import { afterAll, expect, test } from "bun:test";
import { client, createGateway, provider, settle, until } from "../setup.js";

const guri = createGateway();
const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
await emilia.listen();
afterAll(async () => {
  await settle(guri);
  emilia.stop();
  guri.close();
});
const call = (path, input) => [["call", { path, input: JSON.stringify(input) }]];

test("the tasks of a person are cards, in the column of their state, and nobody else has them", async () => {
  const empty = { kind: "board", title: "Board", columns: ["Waiting", "Working now", "Needs attention", "Archived"].map((title) => ({ title, cards: [] })) };
  expect(await emilia.ask("GET /board")).toEqual(empty);
  provider.at = {
    terminal: [[...call("POST /tasks", { goal: "it is there", text: "do it", name: "page" }), ...call("POST /tasks", { goal: "it is right", text: "check it", name: "check" })], "on its way"],
    "guri/emilia/page": [call("task/done", { result: "in page.html" }), "ok"], "guri/emilia/check": ["Is it blue?"],
  };
  await emilia.ask("POST /messages", { channel: "terminal", text: "@guri do it" });
  await settle(guri);
  const { columns } = await emilia.ask("GET /board");
  expect(columns.map(({ cards }) => cards.map(({ title }) => title))).toEqual([[], [], ["check"], ["page"]]);
  const id = guri.channelId("guri/emilia/check");
  expect(columns[2].cards).toEqual([{ id, title: "check", text: "it is right", note: "Is it blue?", agent: "guri", mark: true, live: false, since: expect.any(Number), actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: id } }] }]);
  expect(await ana.ask("GET /board")).toEqual(empty);
});

test("in a chain of tasks that wait, the next one to start is the first", async () => {
  const open = (name, waits) => call("POST /tasks", { goal: name, text: name, name, waits });
  provider.at = { terminal: [open("first"), "ok"], "guri/emilia/first": ["Which one?"] };
  const chain = async (text) => {
    await emilia.ask("POST /messages", { channel: "terminal", text });
    await settle(guri);
  };
  await chain("@guri first");
  for (const [name, before] of [["second", "first"], ["third", "second"]]) {
    provider.at.terminal = [open(name, [guri.channelId(`guri/emilia/${before}`)]), "ok"];
    await chain(`@guri ${name}`);
  }
  const [waiting] = (await emilia.ask("GET /board")).columns;
  expect(waiting.cards.map(({ title }) => title)).toEqual(["second", "third"]);
});

test("the screens ask again when a task changes, and not for each message", async () => {
  const refreshes = () => emilia.of("refresh").filter(({ path }) => path === "GET /board").length;
  expect(refreshes()).toBeGreaterThan(0);
  const before = refreshes();
  await emilia.ask("POST /messages", { channel: "terminal", text: "hello" });
  await until(() => emilia.of("message").some(({ content }) => content.text === "hello"));
  expect(refreshes()).toBe(before);
  await emilia.ask(`POST /channels/${guri.channelId("guri/emilia/check")}/archive`);
  await until(() => refreshes() > before);
  expect(emilia.of("view").map(({ title }) => title).slice(0, 2)).toEqual(["Board", "Wiki"]);
});
