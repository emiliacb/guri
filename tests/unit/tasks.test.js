/** The tasks: what an agent gives another one to do for a person, and how its result comes back. */
import { expect, test } from "bun:test";
import { seenBy } from "../../src/rows.js";
import { close, createGuri, lastRead, provider, settle, until } from "../setup.js";

const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
const write = (guri, text, channel = "terminal", author = "emilia") => guri.send(text, { channel, author });
const texts = (guri, path, person = "emilia") => seenBy(guri, person).messages("c.path = ?", path).map(({ content }) => content.text);
const rowOf = (guri, path, person = "emilia") => seenBy(guri, person).rows.channel.find((row) => row.path === path);
const taskOf = (guri, path, person) => rowOf(guri, path, person)?.task;
const idOf = (guri, path) => guri.channelId(path);
const person = { person: "emilia" };
/** settle() would wait for the ones that never answer. */
const rest = () => Bun.sleep(100);

/** With helper, another bot, in #terminal. */
function create(dir) {
  const guri = createGuri(dir);
  if (!guri.agent("helper")) guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.saveConfig(guri.config = { ...guri.config, channels: { "/": { ...guri.config.channels["/"], bots: ["guri", "helper"] } } });
  return guri;
}
/** Writes to guri, which opens tasks and ends its turn. */
async function open(guri, tasks, { channel = "terminal", author = "emilia" } = {}) {
  provider.at[channel] = [tasks.map((task) => call("POST /tasks", { agent: "helper", text: `do ${task.name}`, goal: `${task.name} is there`, ...task })), "I asked for it", ...(provider.at[channel] ?? [])];
  write(guri, "@guri do it", channel, author);
  await rest();
}

test("a task is a private channel of the agent that does it, and its result wakes who asked, once", async () => {
  const guri = create();
  const wait = Promise.withResolvers();
  provider.at = { terminal: ["The page is there"], "helper/emilia/page": [wait.promise, "It is there"] };
  await open(guri, [{ name: "page" }]);
  const given = provider.requests.map(({ messages }) => JSON.stringify(messages)).find((text) => text.includes("guri in helper/emilia/page"));
  expect(given).toContain("do page");
  expect(given).toContain("page is there");
  expect(given).not.toContain("do it"); // it knows nothing of the conversation
  expect(rowOf(guri, "helper/emilia/page")).toMatchObject({ goal: "page is there", name: "@helper/page" });
  expect(taskOf(guri, "helper/emilia/page")).toEqual({ agent: "helper", by: "guri", from: idOf(guri, "terminal"), state: "working", column: "in progress", step: "Thinking", since: expect.any(Number), waits: [], result: "" });

  wait.resolve([call("task/done", { result: "it is in page.html" })]);
  await settle(guri);
  expect(taskOf(guri, "helper/emilia/page")).toMatchObject({ state: "done", result: "it is in page.html" });
  expect(texts(guri, "terminal")).toEqual(["@guri do it", "opened a task", "I asked for it", 'The task page, with the goal "page is there", is done: it is in page.html', "The page is there"]);
  const before = provider.requests.length;
  write(guri, "thanks", "helper/emilia/page");
  await settle(guri);
  expect(provider.requests).toHaveLength(before + 1);
  expect(taskOf(guri, "helper/emilia/page")).toMatchObject({ state: "done", result: "it is in page.html" });

  provider.at["helper/emilia/page"] = [[call("task/done", { result: "now in blue" })], "ok"];
  write(guri, "make it blue", "helper/emilia/page");
  await settle(guri);
  expect(texts(guri, "terminal").filter((text) => text.startsWith("The task"))).toHaveLength(2);

  provider.at = { "helper/emilia/page": [[call("POST /tasks", { name: "photo", goal: "it is taken", text: "take it" })], "I asked for it", [call("task/done", { result: "with a photo" })], "ok"], "helper/emilia/photo": [[call("task/done", { result: "P" })], "ok"] };
  write(guri, "add a photo", "helper/emilia/page");
  await settle(guri);
  expect(texts(guri, "terminal").filter((text) => text.startsWith("The task")).at(-1)).toEndWith("with a photo");
  close(guri);
});

test("nobody else sees a task: not its card, its result, its channel, or where it was asked", async () => {
  const guri = create();
  provider.at = { "helper/emilia/secret": [[call("task/done", { result: "SECRET" })], "ok"], terminal: ["said"] };
  await open(guri, [{ name: "secret" }]);
  expect(texts(guri, "terminal")).toContain("opened a task");
  expect(texts(guri, "terminal", "ana")).toEqual(["@guri do it", "I asked for it", "said"]);
  expect(guri.attention.unseen("ana").get(idOf(guri, "terminal"))).toBe(3);
  expect(rowOf(guri, "helper/emilia/secret", "ana")).toBeUndefined();
  provider.at.terminal = [[["read", {}], ["recall", { words: "secret" }]], "done"];
  write(guri, "@guri what happened?", "terminal", "ana");
  await settle(guri);
  expect(lastRead()).not.toContain("SECRET");

  await open(guri, [{ name: "inside" }], { channel: "guri/emilia" });
  expect(taskOf(guri, "helper/emilia/inside").from).toBe(idOf(guri, "guri/emilia"));
  close(guri);
});

test("a task only reads what everybody who gets its result can read", async () => {
  const guri = create();
  provider.at = { "helper/emilia": ["ok"] };
  write(guri, "my key is PURPLE", "helper/emilia");
  await settle(guri);
  const looks = [["recall", { words: "purple" }], ["read", { channel: "helper/emilia" }]];
  for (const [channel, name, times] of [["terminal", "open", 0], ["guri/emilia", "alone", 2]]) {
    provider.requests = [];
    provider.at = { [`helper/emilia/${name}`]: [looks, "done"] };
    await open(guri, [{ name }], { channel });
    await settle(guri);
    const given = provider.requests.map(({ messages }) => JSON.stringify(messages)).findLast((text) => text.includes(`guri in helper/emilia/${name}`));
    expect(given.split("my key is PURPLE")).toHaveLength(times + 1);
  }
  close(guri);
});

test("a bot that is cut after it said the end tells it once", async () => {
  const guri = create();
  const wait = Promise.withResolvers();
  provider.at = { "helper/emilia/page": [[call("task/done", { result: "R" })], wait.promise] };
  await open(guri, [{ name: "page" }]);
  guri.stopped = true;
  guri.stopping.resolve();
  close(guri);
  const again = create(guri.dir);
  again.pump();
  await settle(again);
  expect(texts(again, "terminal").filter((text) => text.startsWith("The task"))).toHaveLength(1);
  close(again);
  const third = create(guri.dir);
  third.pump();
  await settle(third);
  expect(provider.requests).toHaveLength(0);
  expect(taskOf(third, "helper/emilia/page").state).toBe("done");
  close(third);
});

test("what an agent creates in a task is of the person that it is for", async () => {
  const guri = create();
  provider.at = { "helper/emilia/page": [[call("POST /channels", { channel: "terminal/notes" }), call("PATCH /channels/:channel", { channel: "terminal/notes", goal: "G" })], "ok"] };
  await open(guri, [{ name: "page" }]);
  expect(rowOf(guri, "terminal/notes")).toMatchObject({ goal: "G" });
  expect(guri.sql("SELECT channel FROM seen WHERE agent = 'guri' AND joined")).toEqual([]);
  close(guri);
});

test("two tasks that end at once are both heard, also with a bot that gives them to itself", async () => {
  const guri = create();
  const wait = Promise.withResolvers();
  const work = async (result) => { await wait.promise; return [call("task/done", { result })]; };
  provider.at = { "helper/emilia/one": [work("ONE")], "guri/emilia/two": [work("TWO")] };
  await open(guri, [{ name: "one" }, { name: "two", agent: undefined }]);
  wait.resolve();
  await settle(guri);
  const heard = provider.requests.filter(({ messages }) => JSON.stringify(messages).includes("is done")).map(({ messages }) => JSON.stringify(messages)).join();
  expect(heard).toContain("ONE");
  expect(heard).toContain("TWO");
  close(guri);
});

test("a task starts when the ones that it waits for end, or when a person writes in it", async () => {
  const guri = create();
  const one = Promise.withResolvers();
  provider.at = { "helper/emilia/one": [one.promise, "ok"] };
  await open(guri, [{ name: "one" }]);
  const first = idOf(guri, "helper/emilia/one");
  await open(guri, [{ name: "two", waits: [first] }, { name: "three", waits: [first] }, { name: "wrong", waits: [99] }]);
  expect(JSON.stringify(guri.find("m.content ->> '$.failed' IS NOT NULL").map(({ content }) => content))).toContain("99 is not a task");
  expect(taskOf(guri, "helper/emilia/two")).toMatchObject({ state: "waiting", step: "After one", waits: [first] });
  write(guri, "start now", "helper/emilia/three");
  await rest();
  expect(taskOf(guri, "helper/emilia/three").state).toBe("needs");
  one.resolve([call("task/done", {})]);
  await settle(guri);
  expect(taskOf(guri, "helper/emilia/two")).toMatchObject({ state: "needs", needs: { text: "ok", failed: false, questions: [{ text: "ok", options: [] }] } });
  close(guri);
});

test("what was written while a task ended does not leave the others waiting, and another end is told", async () => {
  const guri = create();
  const one = Promise.withResolvers();
  provider.at = { "helper/emilia/one": [one.promise, "ok", [call("task/done", { result: "AGAIN" })], "ok"], "helper/emilia/two": [new Promise(() => {})] };
  await open(guri, [{ name: "one" }]);
  await open(guri, [{ name: "two", waits: [idOf(guri, "helper/emilia/one")] }]);
  write(guri, "and quickly", "helper/emilia/one");
  const released = Date.now();
  one.resolve([call("task/done", { result: "R" })]);
  await until(() => taskOf(guri, "helper/emilia/two").state === "working");
  expect(taskOf(guri, "helper/emilia/two").since).toBeGreaterThanOrEqual(released);
  await until(() => provider.requests.some(({ messages }) => JSON.stringify(messages).includes("do two")));
  await until(() => texts(guri, "terminal").filter((text) => text.startsWith("The task")).length === 2);
  close(guri);
});

test("an agent asks, and what the person answers is a message, never a command", async () => {
  const guri = create();
  const questions = [{ text: "Which price?", why: "It changes the page", options: [{ title: "Month", note: "Most do" }, "Year"] }, { text: "Which colors?", many: true }];
  provider.at = { "helper/emilia/page": [[call("task/ask", { questions })], "I need to know"] };
  await open(guri, [{ name: "page" }]);
  const { state, needs } = taskOf(guri, "helper/emilia/page");
  expect([state, needs]).toEqual(["needs", { id: expect.any(Number), failed: false, text: "Which price?", questions: [
    { text: "Which price?", why: "It changes the page", many: false, options: [{ title: "Month", note: "Most do" }, { title: "Year" }] }, { text: "Which colors?", many: true, options: [] },
  ] }]);
  const answer = (answers, id = needs.id) => guri.call("POST /channels/:channel/answers", { channel: idOf(guri, "helper/emilia/page"), id, answers }, person);
  await expect(async () => answer(["Year"], 1)).toThrow("does not ask that");
  await expect(async () => answer([null, " "])).toThrow("no answer");
  answer(["Year", ["red", "blue"]]);
  await settle(guri);
  expect(lastRead()).toContain("Which price? Year\\nWhich colors? red, blue");
  expect(taskOf(guri, "helper/emilia/page").needs.text).toBe("ok");
  answer(["/clear"], taskOf(guri, "helper/emilia/page").needs.id);
  await settle(guri);
  expect(lastRead()).toContain("Which price?"); // it forgot nothing
  close(guri);
});

test("one that failed can be tried again or skipped, and what waited for it goes on", async () => {
  const guri = create();
  provider.at = { terminal: [], "helper/emilia/one": [[call("task/failed", { why: "no network" })], "sorry"], "helper/emilia/two": ["two started"] };
  await open(guri, [{ name: "one" }]);
  const one = idOf(guri, "helper/emilia/one");
  await open(guri, [{ name: "two", waits: [one] }]);
  const failed = taskOf(guri, "helper/emilia/one");
  expect(failed).toMatchObject({ state: "needs", needs: { failed: true, text: "no network", questions: [{ options: [{ title: "Try again" }, { title: "Skip it" }] }] } });
  expect(await guri.call("POST /channels/:channel/answers", { channel: one, id: failed.needs.id, answers: ["Skip it"] }, person)).toEqual({});
  await settle(guri);
  expect(taskOf(guri, "helper/emilia/one")).toMatchObject({ state: "done", result: "" });
  expect(taskOf(guri, "helper/emilia/two").needs.text).toBe("two started");
  expect(texts(guri, "terminal")).toContain('The task one, with the goal "one is there", was archived by emilia before it was met');
  close(guri);
});

test("archiving stops a task and keeps it stopped, and writing in it opens it again", async () => {
  const guri = create();
  provider.at = { "helper/emilia/one": [new Promise(() => {}), "back"] };
  await open(guri, [{ name: "one" }]);
  await open(guri, [{ name: "two", waits: [idOf(guri, "helper/emilia/one")] }]);
  const archive = (name) => guri.call("POST /channels/:channel/archive", { channel: idOf(guri, `helper/emilia/${name}`) }, person);
  archive("two");
  archive("one");
  await settle(guri);
  guri.channelId("helper/emilia/two/notes");
  await settle(guri);
  expect(["one", "two"].map((name) => taskOf(guri, `helper/emilia/${name}`).state)).toEqual(["done", "done"]);
  expect(guri.logOf("channels", idOf(guri, "helper/emilia/one"))).toEqual([{ at: expect.any(Number), by: "emilia", was: { archived: false } }]);
  close(guri);

  const again = create(guri.dir);
  again.pump();
  await settle(again);
  expect(provider.requests).toHaveLength(0);
  provider.at = { "helper/emilia/one": ["back"] };
  write(again, "go on", "helper/emilia/one");
  await settle(again);
  expect(taskOf(again, "helper/emilia/one")).toMatchObject({ state: "needs", needs: { text: "back" } });
  expect(() => again.call("POST /channels/:channel/archive", { channel: "terminal" }, person)).toThrow("not a task");
  close(again);
});

test("an agent that waits for the tasks that it opened says it, and one that a person stopped too", async () => {
  const guri = create();
  provider.at = { "helper/emilia/big": [[call("POST /tasks", { goal: "part", text: "a part", agent: "guri" })], "it is on its way", "all done"], "guri/emilia/part": [new Promise(() => {})] };
  await open(guri, [{ name: "big" }]);
  await until(() => taskOf(guri, "guri/emilia/part")?.state === "working" && taskOf(guri, "helper/emilia/big").state === "waiting");
  expect(taskOf(guri, "helper/emilia/big")).toMatchObject({ step: "After part", waits: [idOf(guri, "guri/emilia/part")] });
  guri.call("DELETE /channels/:channel/turn", { channel: idOf(guri, "guri/emilia/part") }, person);
  await until(() => taskOf(guri, "guri/emilia/part").step === "Stopped");
  close(guri);
});

test("an agent that spends accounts works for a bot only with the one of the person who asked", async () => {
  const guri = create();
  guri.call("PATCH /agents/:name", { name: "helper", model: "mine" }, person);
  await guri.unlock("emilia", "secret");
  await guri.connect("emilia", "mine", "token-emilia");
  provider.at = { "helper/emilia/page": [[call("task/done", { result: "R" })], "ok"] };
  await open(guri, [{ name: "page" }]);
  expect(provider.requests.filter(({ account }) => account).map(({ account }) => account)).toEqual(["token-emilia", "token-emilia"]);
  expect(texts(guri, "terminal").some((text) => text.includes("is done: R"))).toBe(true);
  provider.requests = [];
  await open(guri, [{ name: "page" }], { author: "ana" });
  expect(lastRead()).toContain("connect your Mine account");
  expect(provider.requests.filter(({ account }) => account)).toEqual([]);
  expect(guri.exists("helper/ana/page")).toBe(false);
  close(guri);
});

test("tasks that open others without end stop, and say it", async () => {
  const guri = create();
  const next = [call("POST /tasks", { goal: "more", text: "more", agent: "helper", name: "more" })];
  provider.at = { terminal: Array.from({ length: 60 }, (_, i) => i % 2 ? "on its way" : next) };
  for (let i = 1; i <= 30; i++) provider.at[`helper/emilia/more${i > 1 ? ` ${i}` : ""}`] = [[call("task/done", {})], "ok"];
  write(guri, "@guri begin");
  await settle(guri);
  await settle(guri);
  expect(guri.channels().filter((path) => path.startsWith("helper/emilia/more"))).toHaveLength(20);
  expect(JSON.stringify(guri.find("m.content ->> '$.failed' IS NOT NULL"))).toContain("20 tasks led to this one");
  close(guri);
});

test("whoever opens a channel inside the conversation with an agent says its goal, and it is a task", async () => {
  const guri = create();
  const post = (channel, goal) => guri.create(channel, "emilia", "emilia", goal);
  for (const goal of [undefined, "", "  "]) expect(() => post("@helper/trip", goal)).toThrow("needs a goal");
  await expect((async () => guri.call("POST /messages", { channel: "@helper/trip", text: "hello" }, person))()).rejects.toThrow("there is no channel");
  expect(guri.exists("helper/emilia/trip")).toBe(false);

  provider.at = { "helper/emilia/trip": ["Which hotel?"], "helper/emilia/trip/hotel": [[call("task/done", { result: "booked" })], "ok"] };
  const join = post("@helper/trip", " /clear is explained ");
  await settle(guri);
  expect(texts(guri, "helper/emilia/trip")).toEqual([" /clear is explained", "Which hotel?"]);
  expect(texts(guri, "helper/emilia")).toEqual(["opened a task"]);
  expect(rowOf(guri, "helper/emilia/trip")).toMatchObject({ id: join, goal: "/clear is explained", task: { by: "emilia", agent: "helper", from: idOf(guri, "helper/emilia"), state: "needs" } });

  post("@helper/trip/hotel", "it is booked");
  await settle(guri);
  expect(taskOf(guri, "helper/emilia/trip/hotel")).toMatchObject({ state: "done", result: "booked" });
  expect(texts(guri, "helper/emilia/trip").at(-1)).toContain("is done: booked");
  expect(() => post("@helper/trip", "again")).toThrow("already exists");

  expect(() => guri.call("PATCH /channels/:channel", { channel: join, goal: "" }, person)).toThrow("a task needs a goal");
  const [opening] = guri.find("c.id = ?", join);
  expect(() => guri.take(opening.id, "emilia")).toThrow("Archive it");
  for (const path of ["terminal/x", "#new", "@ana/x"]) expect(guri.exists(guri.channelPath(guri.create(path, "emilia")))).toBe(true);
  close(guri);
});

test("one from when no goal was needed opens and answers, and is not a task", async () => {
  const guri = create();
  const id = idOf(guri, "helper/emilia/old");
  expect(await guri.call("GET /channels/:channel", { channel: "@helper/old" }, person)).toEqual({ join: id });
  provider.at = { "helper/emilia/old": ["hello"] };
  write(guri, "hi", "helper/emilia/old");
  await settle(guri);
  expect(texts(guri, "helper/emilia/old")).toEqual(["hi", "hello"]);
  expect(taskOf(guri, "helper/emilia/old")).toBeUndefined();
  guri.call("PATCH /channels/:channel", { channel: id, name: "older" }, person);
  close(guri);
});

test("a task that is put in a column stays there until something new happens, and that starts and stops nothing", async () => {
  const guri = create();
  const wait = Promise.withResolvers();
  provider.at = { "helper/emilia/one": ["Which one?", "And now?", [call("task/done", { result: "ok" })], "ok"], "helper/emilia/slow": [wait.promise] };
  await open(guri, [{ name: "one" }, { name: "slow" }, { name: "last", waits: [] }]);
  const move = (name, status, who = person) => guri.call("PATCH /channels/:channel", { channel: `@helper/${name}`, status }, who);
  const at = (name) => { const { column, state } = taskOf(guri, `helper/emilia/${name}`); return [column, state]; };
  expect([at("one"), at("slow")]).toEqual([["blocked", "needs"], ["in progress", "working"]]);
  const before = [provider.requests.length, texts(guri, "terminal")];

  for (const column of ["to do", "in progress", "done"]) {
    move("one", column);
    expect(at("one")).toEqual([column, column === "done" ? "done" : "needs"]);
  }
  expect(taskOf(guri, "helper/emilia/one").needs).toBeUndefined();
  move("one", "");
  expect(at("one")).toEqual(["blocked", "needs"]);
  move("slow", "done");
  expect(at("slow")).toEqual(["done", "working"]); // it goes on
  await rest();
  expect([provider.requests.length, texts(guri, "terminal")]).toEqual(before);

  move("one", "to do");
  write(guri, "the first", "helper/emilia/one");
  await rest();
  expect(at("one")).toEqual(["blocked", "needs"]);
  write(guri, "end it", "helper/emilia/one");
  await rest();
  move("one", "in progress"); // out of Done, and it is not over anywhere
  expect([at("one"), taskOf(guri, "helper/emilia/one").step]).toEqual([["in progress", "waiting"], "Open again"]);
  const count = provider.requests.length;
  guri.pump();
  await rest();
  expect(provider.requests).toHaveLength(count); // the agent does not start
  guri.call("POST /channels/:channel/archive", { channel: "@helper/one" }, person);
  expect(at("one")).toEqual(["done", "done"]);

  wait.resolve("Is it like this?");
  await settle(guri);
  expect(at("slow")).toEqual(["blocked", "needs"]); // it asks something new
  provider.at["helper/emilia"] = [[call("PATCH /channels/:channel", { channel: "@helper/slow", status: "done" })], "moved"];
  write(guri, "put it in done", "helper/emilia");
  await settle(guri);
  expect(at("slow")).toEqual(["done", "done"]);
  provider.at["helper/emilia/slow"] = [[call("PATCH /channels/:channel", { status: "to do" })], "moved"];
  write(guri, "put this in to do", "helper/emilia/slow");
  await settle(guri);
  expect(at("slow")).toEqual(["to do", "needs"]);
  close(guri);
});
