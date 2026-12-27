/** A task that the agent that opened it stops, asks and lets go on. */
import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { seenBy } from "../../src/rows.js";
import { openBoat } from "../boat.js";
import { close, createGuri, lastRead, provider, settle, until } from "../setup.js";

let boat;
let guri;
afterEach(async () => {
  await settle(guri);
  close(guri);
  boat?.close();
  boat = undefined;
});

const LEAVES = `85.${process.pid}`; // the process id tells its programs from the ones of another run
const PAGE = "helper/emilia/page";
const person = { person: "emilia" };
const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
const task = (name, more) => call("POST /tasks", { agent: "helper", goal: `${name} is there`, text: `do ${name}`, name, ...more });
const stop = (channel = PAGE) => call("DELETE /channels/:channel/turn", { channel });
const ask = (text, channel = PAGE) => call("POST /channels/:channel/questions", { channel, text });
const send = (channel, text) => call("POST /messages", { channel, text });
const never = () => new Promise(() => {});
const taskOf = (path) => seenBy(guri, "emilia").rows.channel.find((row) => row.path === path).task;
const texts = (path) => guri.find("c.path = ? AND m.content ->> '$.text' IS NOT NULL", path).map(({ content }) => content.text);
const running = (command) => Bun.spawnSync(["pgrep", "-f", command]).stdout.toString();
const requestsIn = (path) => provider.requests.filter(({ messages }) => JSON.stringify(messages).includes(` in ${path}, `)).length;

function create(dir) {
  guri = createGuri(dir);
  if (!guri.agent("helper")) guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.config.channels["/"].bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
}
/** What guri does in #terminal when somebody writes to it, and what it got back. */
async function does(calls, author = "emilia") {
  provider.at.terminal = [calls, "ok"];
  guri.send("@guri do it", { channel: "terminal", author });
  await until(() => !provider.at.terminal.length);
  await Bun.sleep(50);
  return guri.find("c.path = 'terminal' AND m.content ->> '$.result' IS NOT NULL").slice(-calls.length).map(({ content }) => content.result);
}

test.each(["this computer", "a machine of boat"])("an agent stops its task in the middle of a command in %s, asks it, and it goes on from there", async (where) => {
  create();
  if (where !== "this computer") {
    boat = openBoat();
    guri.saveConfig(Object.assign(guri.config, { boat: { url: boat.url } }));
    guri.keys["boat-api-key"] = "boat_test";
    guri.readPaths();
  }
  const seconds = `${boat ? 83 : 84}.${process.pid}`;
  provider.at = { [PAGE]: [[["bash", { command: `echo half > note; sleep ${seconds}1 & sleep ${seconds}2` }], ["bash", { command: "echo more > note" }]]] };
  await does([task("page")]);
  await until(() => running(`sleep ${seconds}1`) && running(`sleep ${seconds}2`));
  await does([task("after", { waits: [guri.channelId(PAGE)] })]);

  expect(await does([stop()])).toEqual(["Stopped. What it did is still there."]);
  await until(() => !running(`sleep ${seconds}`));
  expect(taskOf(PAGE)).toMatchObject({ state: "stopped", column: "blocked", step: "Stopped by guri · 1 task after it" });
  expect(texts(PAGE)).toEqual(["do page", "guri stopped helper."]);
  expect(taskOf("helper/emilia/after")).toMatchObject({ state: "todo", step: "After page" });

  provider.at[PAGE] = ["I was writing the note"];
  const before = requestsIn(PAGE);
  expect(await does([ask("what were you doing?")])).toEqual(["I was writing the note"]);
  expect(requestsIn(PAGE)).toBe(before + 1);
  expect(taskOf(PAGE)).toMatchObject({ column: "blocked", step: "Stopped by guri · 1 task after it" });
  expect(texts(PAGE).slice(-2)).toEqual(["what were you doing?", "I was writing the note"]);

  provider.at[PAGE] = [[["bash", { command: "cat note" }], call("task/done", { result: "R" })], "ok"];
  await does([send(PAGE, "go on")]);
  await until(() => taskOf(PAGE).state === "done");
  const { messages } = provider.requests.findLast((one) => JSON.stringify(one.messages).includes("go on"));
  for (const part of ["do page", "page is there", "guri stopped it halfway", "guri stopped it before it started", "half\\n", "go on"]) expect(JSON.stringify(messages)).toContain(part.replace("\\n", ""));
  expect(guri.find("c.path = ? AND m.content ->> '$.result' = 'half'", PAGE)).toHaveLength(1);
  await until(() => taskOf("helper/emilia/after").needs?.text === "ok");
}, 20_000);

test("a program with a secret that is stopped in a machine of boat leaves nothing there", async () => {
  boat = openBoat();
  create();
  guri.saveConfig(Object.assign(guri.config, { boat: { url: boat.url } }));
  guri.keys["boat-api-key"] = "boat_test";
  guri.readPaths();
  const halt = new AbortController();
  const ran = guri.call("program/run", { command: ["/bin/bash", "-c", `echo $HOME > ${boat.root}/home; sleep ${LEAVES}1 & sleep ${LEAVES}2`], seconds: 60, home: ["HOME"] }, { ...person, bot: "helper", channel: guri.channelId("terminal"), signal: halt.signal });
  await until(() => running(`sleep ${LEAVES}2`));
  halt.abort("guri");
  expect(await ran).toMatchObject({ code: 137 });
  expect(running(`sleep ${LEAVES}`)).toBe("");
  const home = readFileSync(join(boat.root, "home"), "utf8").trim();
  expect(home).not.toBe("");
  expect(await Bun.$`test -e ${home}`.nothrow().then(({ exitCode }) => exitCode)).toBe(1);
}, 20_000);

test("nothing but a person or who opened it wakes a stopped task, also after guri opens again", async () => {
  create();
  const part = Promise.withResolvers();
  provider.at = { [PAGE]: [[task("part", { agent: "guri" })], never()], "guri/emilia/part": [part.promise, "ok"] };
  await does([task("page")]);
  await does([send(PAGE, "BEFORE"), stop()]);
  part.resolve([send(PAGE, "FROM THE PART")]);
  await settle(guri);
  expect(taskOf(PAGE).step).toBe("Stopped by guri");
  const before = requestsIn(PAGE);
  guri.pump();
  await settle(guri);
  close(guri);
  create(guri.dir);
  guri.pump();
  await settle(guri);
  expect(requestsIn(PAGE)).toBe(0);
  expect(before).toBeGreaterThan(0);
  guri.send("/help", { channel: PAGE, author: "emilia" });
  await settle(guri);
  expect(taskOf(PAGE).step).toBe("Stopped by guri");
  expect(provider.requests).toHaveLength(0);

  provider.at = { [PAGE]: ["back"] };
  guri.send("go on", { channel: PAGE, author: "emilia" });
  await settle(guri);
  expect(taskOf(PAGE).step).toBe("Waiting for part");
  expect(provider.requests.some(({ messages }) => JSON.stringify(messages).includes("FROM THE PART"))).toBe(true);
});

test("a stopped task says how many go after it, also after another one, and they start when it is done", async () => {
  create();
  provider.at = { [PAGE]: [never(), [call("task/done", {})], "ok"] };
  await does([task("page")]);
  await does([task("next", { waits: [guri.channelId(PAGE)] })]);
  await does([task("last", { waits: [guri.channelId("helper/emilia/next")] })]);
  await does([stop()]);
  expect(taskOf(PAGE)).toMatchObject({ state: "stopped", step: "Stopped by guri · 2 tasks after it" });
  expect(taskOf("helper/emilia/last")).toMatchObject({ state: "todo", column: "to do", step: "After next" });
  guri.send("go on", { channel: PAGE, author: "emilia" });
  await until(() => taskOf(PAGE).state === "done" && taskOf("helper/emilia/next").state !== "todo");
});

test("a stopped task that a person puts in Done is done", async () => {
  create();
  provider.at = { [PAGE]: [never()] };
  await does([task("page")]);
  await does([stop()]);
  guri.call("PATCH /channels/:channel", { channel: "@helper/page", status: "done" }, person);
  await settle(guri);
  expect(taskOf(PAGE)).toMatchObject({ state: "done", column: "done" });
});

test("a question is one answer in words, whatever the agent of the task tries", async () => {
  create();
  provider.at = { [PAGE]: [never()] };
  await does([task("page")]);
  await does([stop()]);
  const before = provider.requests.length;
  provider.at[PAGE] = [[["bash", { command: "touch asked" }], call("task/done", {}), send("terminal", "x")]];
  expect(await does([ask("are you done?")])).toEqual(["Error: helper did not answer in words"]);
  expect(provider.requests).toHaveLength(before + 3); // two of guri and one of helper
  expect(taskOf(PAGE).step).toBe("Stopped by guri");
  expect(guri.find("c.path = ? AND m.content -> '$.blocks' IS NOT NULL", PAGE)).toEqual([]);
  expect(texts("terminal")).not.toContain("x");
});

test("an agent that asks and lets go on without end is under the same limit", async () => {
  create();
  provider.at = { [PAGE]: [never()] };
  await does([task("page")]);
  await does([stop()]);
  const asks = () => [ask("and now?"), send(PAGE, "go on")];
  let i = 0;
  provider.at.terminal = { shift: () => i++ % 2 ? "ok" : asks() };
  let j = 0;
  provider.at[PAGE] = { shift: () => j++ % 2 ? "ok" : [send("terminal", "again")] };
  guri.send("@guri go", { channel: "terminal", author: "emilia" });
  await settle(guri);
  await settle(guri);
  expect(guri.find("m.content ->> '$.from' IS NOT NULL").length).toBeLessThanOrEqual(20);
  expect([...guri.turns]).toEqual([]);
});

test("only the agent that opened a task stops it, from where it did, for who it is for, and while it works", async () => {
  create();
  provider.at = { [PAGE]: [[stop("terminal"), stop(PAGE)], never()] };
  await does([task("page")]);
  const own = guri.find("c.path = ? AND m.content ->> '$.result' IS NOT NULL", PAGE).map(({ content }) => content.result);
  expect(own).toEqual([expect.stringContaining("not a task that you opened"), expect.stringContaining("not a task that you opened")]);
  expect(await does([stop(), ask("?")], "ana")).toEqual([expect.stringContaining("private"), expect.stringContaining("private")]);
  expect(await does([ask("?")])).toEqual([expect.stringContaining("only a task that is stopped")]);
  provider.at["guri/emilia"] = [[stop()], "ok"];
  guri.send("stop it", { channel: "guri/emilia", author: "emilia" });
  await until(() => !provider.at["guri/emilia"].length);
  expect(lastRead()).toContain("not a task that you opened from here");
  expect(taskOf(PAGE).state).toBe("working");

  await does([stop()]);
  expect(await does([stop()])).toEqual([expect.stringContaining("is not working now")]);
  guri.call("POST /channels/:channel/archive", { channel: "@helper/page" }, person);
  expect(await does([ask("?")])).toEqual([expect.stringContaining("only a task that is stopped")]);
});

test("a person who had written something when the agent stopped the task is answered", async () => {
  create();
  provider.at = { [PAGE]: [never(), "for you"] };
  await does([task("page")]);
  guri.send("do it in blue", { channel: PAGE, author: "emilia" });
  expect(await does([stop()])).toEqual([expect.stringContaining("goes on with what a person had written")]);
  await settle(guri);
  expect(taskOf(PAGE).needs.text).toBe("for you");
});

test("a task that was stopped after a lot of work does not forget it", async () => {
  create();
  guri.config.channels["/"].history_chars = 1_000;
  guri.saveConfig(guri.config);
  provider.at = { [PAGE]: [[["bash", { command: "head -c 5000 /dev/zero | tr '\\0' x" }]], never()] };
  await does([task("page")]);
  await until(() => guri.find("c.path = ? AND m.content ->> '$.result' LIKE '%xxx'", PAGE).length);
  await does([stop()]);
  provider.at[PAGE] = ["much"];
  await does([ask("what do you have?")]);
  const { messages } = provider.requests.find((one) => JSON.stringify(one.messages).includes("Added by guri: you are stopped"));
  expect(JSON.stringify(messages)).toContain("do page");
  expect(JSON.stringify(messages)).toContain("xxxxx");
});
