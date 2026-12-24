/** The tasks: what an agent gives another one to do for a person, and how its result comes back. */
import { expect, test } from "bun:test";
import { seenBy } from "../../src/rows.js";
import { close, createGuri, lastRead, provider, settle } from "../setup.js";

const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
const write = (guri, text, channel = "terminal", author = "emilia") => guri.send(text, { channel, author });
const texts = (guri, path, person = "emilia") => seenBy(guri, person).messages("c.path = ?", path).map(({ content }) => content.text);
const rowOf = (guri, path, person = "emilia") => seenBy(guri, person).rows.channel.find((row) => row.path === path);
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

  wait.resolve([call("task/done", { result: "it is in page.html" })]);
  await settle(guri);
  expect(texts(guri, "terminal")).toEqual(["@guri do it", "opened a task", "I asked for it", 'The task page, with the goal "page is there", is done: it is in page.html', "The page is there"]);
  const before = provider.requests.length;
  write(guri, "thanks", "helper/emilia/page");
  await settle(guri);
  expect(provider.requests).toHaveLength(before + 1);

  provider.at["helper/emilia/page"] = [[call("task/done", { result: "now in blue" })], "ok"];
  write(guri, "make it blue", "helper/emilia/page");
  await settle(guri);
  expect(texts(guri, "terminal").filter((text) => text.startsWith("The task"))).toHaveLength(2);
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
