import { afterAll, expect, test } from "bun:test";
import { client, close, createGateway, createGuri, provider, settle, until } from "../setup.js";

const guri = createGateway();
const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
await emilia.listen();
afterAll(async () => {
  await settle(guri);
  emilia.stop();
  guri.close();
});
const call = (path, input) => [["call", { path, input: JSON.stringify(input) }]];

test("the tasks of a person are cards, in the column of what happens with them, and nobody else has them", async () => {
  const empty = { kind: "board", title: "Board", columns: ["To do", "In progress", "Blocked", "Done"].map((title) => ({ title, drop: { path: "PATCH /channels/:channel", input: { status: title.toLowerCase() }, as: "channel" }, cards: [] })) };
  expect(await emilia.ask("GET /board")).toEqual(empty);
  const task = (name, more) => call("POST /tasks", { goal: `${name} is right`, text: "do it", name, ...more })[0];
  provider.at = {
    terminal: [["page", "check", "slow"].map((name) => task(name)), "on its way"],
    "guri/emilia/page": [call("task/done", { result: "in page.html" }), "ok"], "guri/emilia/check": ["Is it blue?"], "guri/emilia/slow": [new Promise(() => {})],
  };
  await emilia.ask("POST /messages", { channel: "terminal", text: "@guri do it" });
  const idOf = (name) => guri.channelId(`guri/emilia/${name}`);
  const titles = async (who = emilia) => (await who.ask("GET /board")).columns.map(({ cards }) => cards.map(({ title }) => title).sort());
  const has = async (all) => { let seen; await until(async () => Bun.deepEquals(seen = await titles(), all), () => `${JSON.stringify(all)}, and not ${JSON.stringify(seen)}`); };
  await has([[], ["slow"], ["check"], ["page"]]);
  const { cards } = (await emilia.ask("GET /board")).columns[2];
  expect(cards).toEqual([{ id: idOf("check"), title: "check", text: "check is right", note: "Is it blue?", agent: "guri", live: false, since: expect.any(Number), actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: idOf("check") } }] }]);

  provider.at["guri/emilia/trip"] = [[task("after", { waits: [idOf("slow")] })], "I asked for it"];
  provider.at["guri/emilia/trip/hotel"] = [call("task/failed", { why: "no rooms" }), "ok"];
  guri.create("@guri/trip", "emilia", "emilia", "all is booked"); // by the person, and one more level inside
  await has([["after"], ["slow"], ["check", "trip"], ["page"]]);
  guri.create("@guri/trip/hotel", "emilia", "emilia", "it is booked");
  guri.create("@guri/secret", "ana", "ana", "nobody knows");
  guri.create("terminal/talk", "emilia");
  guri.channelId("guri/emilia/old");
  await has([["after"], ["slow"], ["check", "trip", "trip/hotel"], ["page"]]);
  const { columns } = await emilia.ask("GET /board");
  expect([columns[0], columns[2]].map((column) => column.cards.map(({ note }) => note))).toEqual([["After slow"], ["no rooms", "Waiting for after", "Is it blue?"]]);
  expect(await titles(ana)).toEqual([[], [], ["secret"], []]);

  await emilia.ask(`POST /channels/${idOf("trip/hotel")}/archive`);
  await emilia.ask(`DELETE /channels/${idOf("slow")}/turn`);
  await emilia.ask(`PATCH /channels/${idOf("check")}`, { name: "colors" });
  await has([["after"], [], ["colors", "slow", "trip"], ["page"]]);
  expect((await emilia.ask("GET /board")).columns[2].cards.find(({ title }) => title === "slow").note).toBe("Stopped by emilia · 1 task after it");

  await emilia.ask(`PATCH /channels/${idOf("colors")}`, (await emilia.ask("GET /board")).columns[0].drop.input);
  await has([["after", "colors"], [], ["slow", "trip"], ["page"]]);
  await emilia.ask(`POST /channels/${idOf("page")}/archive`);
  await has([["after", "colors"], [], ["slow", "trip"], []]);
  await settle(guri);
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
  const cards = (await emilia.ask("GET /board")).columns.flatMap((column) => column.cards);
  expect(cards.map(({ title }) => title).filter((title) => ["second", "third"].includes(title))).toEqual(["second", "third"]);
});

test("the screens ask again when a task changes, and not for each message", async () => {
  const refreshes = () => emilia.of("refresh").filter(({ path }) => path === "GET /board").length;
  expect(refreshes()).toBeGreaterThan(0);
  const before = refreshes();
  await emilia.ask("POST /messages", { channel: "terminal", text: "hello" });
  await until(() => emilia.of("message").some(({ content }) => content.text === "hello"));
  expect(refreshes()).toBe(before);
  await emilia.ask(`POST /channels/${guri.channelId("guri/emilia/colors")}/archive`);
  await until(() => refreshes() > before);
  expect(emilia.of("view").map(({ title }) => title).slice(0, 2)).toEqual(["Board", "Wiki"]);
});

test("a person who moves a task to Done says that its goal was met: it stops, what waits for it starts, and moving it back opens it again", async () => {
  const guri = createGuri();
  const person = { person: "emilia" };
  const texts = (path) => guri.find("c.path = ? AND m.content ->> '$.text' IS NOT NULL", path).map(({ content }) => content.text);
  const taskOf = (path) => guri.tasks.rowOf(guri.channelId(path));
  const open = async (...tasks) => {
    provider.at.terminal = [tasks.map(({ name, waits }) => call("POST /tasks", { goal: `${name} is there`, text: `do ${name}`, name, waits })[0]), "I asked for it"];
    guri.send("@guri do it", { channel: "terminal", author: "emilia" });
    await Bun.sleep(100);
  };
  provider.at = { "guri/emilia/slow": [new Promise(() => {}), "back"], "guri/emilia/asks": ["Which one?"], "guri/emilia/next": ["started"], "guri/emilia/last": [] };
  await open({ name: "slow" }, { name: "asks" });
  const idAt = (name) => guri.channelId(`guri/emilia/${name}`);
  await open({ name: "next", waits: [idAt("slow"), idAt("asks")] });
  await open({ name: "last", waits: [idAt("next")] });
  const move = (name, status) => guri.call("PATCH /channels/:channel", { channel: `@guri/${name}`, status }, person);
  const at = (name) => { const { state, column, result } = taskOf(`guri/emilia/${name}`); return [state, column, result]; };

  move("asks", "done");
  expect([at("asks"), at("next")[0]]).toEqual([["done", "done", ""], "todo"]);
  move("slow", "done");
  await settle(guri);
  expect(at("slow")).toEqual(["done", "done", ""]);
  expect(texts("guri/emilia/slow")).toEqual(["do slow", "emilia moved it to Done."]);
  expect(taskOf("guri/emilia/next").needs.text).toBe("started");
  move("last", "done"); // before it started
  expect(guri.find("c.path = 'guri/emilia/last'").at(-1).content.end).toEqual({ done: "" });
  move("next", "done");
  await settle(guri);
  expect([at("last"), texts("guri/emilia/last")]).toEqual([["done", "done", ""], ["do last", "emilia moved it to Done."]]);

  const count = provider.requests.length;
  move("slow", "in progress");
  await settle(guri);
  expect([at("slow"), taskOf("guri/emilia/slow").step, provider.requests.length]).toEqual([["stopped", "in progress", undefined], "Open again", count]);
  guri.send("go on", { channel: "guri/emilia/slow", author: "emilia" });
  await settle(guri);
  expect(taskOf("guri/emilia/slow")).toMatchObject({ state: "needs", column: "blocked", needs: { text: "back" } });
  close(guri);
});
