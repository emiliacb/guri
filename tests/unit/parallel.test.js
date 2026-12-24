/** A bot works in several channels at the same time, and in each one it does one thing at a time. */
import { expect, test } from "bun:test";
import { seenBy } from "../../src/rows.js";
import { decide } from "../../src/turns.js";
import { addPlugin, close, createData, createGuri, provider, settle, until } from "../setup.js";

const write = (guri, text, channel, author = "emilia") => guri.send(text, { channel, author });
const texts = (guri, channel) => guri.find("c.path = ? AND m.content ->> '$.text' IS NOT NULL", channel).map(({ content }) => content.text);
const isIdle = (guri) => ![...guri.states.values()].some((state) => decide(state));
const wait = () => Promise.withResolvers();
const lastOf = (text) => JSON.stringify(provider.requests.findLast(({ messages }) => JSON.stringify(messages).includes(text)).messages);

/** With the channels guri/emilia/a and /b. */
function createTwo(dir) {
  const guri = createGuri(dir);
  for (const name of ["a", "b"]) guri.create(`@guri/${name}`, "emilia");
  return guri;
}
/** As if the gateway died: nothing else is saved. */
function crash(guri) {
  guri.stopped = true;
  guri.stopping.resolve();
  close(guri);
  return createGuri(guri.dir);
}

test("each channel has a turn of its own, which knows nothing of the others, and Stop ends only one", async () => {
  const guri = createTwo();
  const [a, b] = [wait(), wait()];
  provider.at = { "guri/emilia/a": [a.promise], "guri/emilia/b": [b.promise] };
  write(guri, "do ALPHA", "guri/emilia/a");
  write(guri, "do BETA", "guri/emilia/b");
  await until(() => provider.requests.length === 2);
  expect(lastOf("ALPHA")).not.toContain("BETA");
  write(guri, "and GAMMA", "guri/emilia/a");
  await Bun.sleep(20);
  expect(provider.requests).toHaveLength(2);
  await guri.call("DELETE /channels/:channel/turn", { channel: "guri/emilia/b" }, { person: "emilia" });
  a.resolve("alpha is done");
  await settle(guri);
  expect(texts(guri, "guri/emilia/b").slice(-2)).toEqual(["do BETA", "emilia stopped guri."]);
  expect(texts(guri, "guri/emilia/a").slice(-3)).toEqual(["and GAMMA", "alpha is done", "ok"]);
  expect(isIdle(guri)).toBe(true);
  close(guri);
});

test("turns that a crash cut go on, and nothing is answered twice or lost", async () => {
  const guri = createTwo();
  provider.at = { "guri/emilia/a": [new Promise(() => {})], "guri/emilia/b": [[["bash", { command: "echo STEP" }]], new Promise(() => {})] };
  write(guri, "first", "guri/emilia/a"); // it has no row of the bot yet, and what b reads next has a higher id
  write(guri, "second", "guri/emilia/b");
  await until(() => provider.requests.length === 3);
  write(guri, "third", "guri/emilia/b");

  const again = crash(guri);
  provider.at = { "guri/emilia/a": ["one"], "guri/emilia/b": ["two", "three"] };
  again.pump();
  await settle(again);
  expect(lastOf("second")).toContain("STEP");
  const said = [texts(again, "guri/emilia/a"), texts(again, "guri/emilia/b")];
  expect(said).toEqual([["first", "one"], ["second", "third", "two", "three"]]);

  provider.requests = [];
  const last = crash(again);
  expect(isIdle(last)).toBe(true);
  close(last);
});

test("what a tool that was cut had saved says the same after the other channel went on", async () => {
  const guri = createTwo();
  const slow = wait();
  provider.at = { "guri/emilia/a": [[["bash", { command: "sleep 0.2; echo A" }]], "a"], "guri/emilia/b": [slow.promise] };
  write(guri, "for b", "guri/emilia/b");
  write(guri, "for a", "guri/emilia/a");
  await until(() => guri.find("m.content ->> '$.call' IS NOT NULL").length);
  slow.resolve("b"); // b is answered between the start of the tool and its result, which are the same row
  await settle(guri);
  const before = [...guri.states].sort().map((one) => JSON.stringify(one));
  const again = crash(guri);
  expect([...again.states].sort().map((one) => JSON.stringify(one))).toEqual(before);
  expect(isIdle(again)).toBe(true);
  close(again);
});

test("a message from before a bot was in the channel, and the ones that guri saved before it worked in several, wake nobody", async () => {
  const guri = createTwo();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  write(guri, "@helper are you there?", "terminal"); // it is not
  const { id } = guri.dispatch({ channel: guri.channelId("helper/emilia"), author: "emilia", content: { text: "hello" } });
  guri.save({ channel: guri.channelId("helper/emilia"), author: "helper", content: { text: "hi" }, read: id });
  guri.saveConfig(guri.config = { ...guri.config, channels: { "/": { ...guri.config.channels["/"], bots: ["guri", "helper"] } } });
  const again = crash(guri);
  again.pump();
  await settle(again);
  expect(isIdle(again)).toBe(true);
  expect(provider.requests).toEqual([]);
  close(again);
});

test("what a provider gets before the turn does not change when something changes in the middle", async () => {
  const guri = createTwo();
  provider.at = { "guri/emilia/a": [[["bash", { command: "echo 1" }]], [["profile", { name: "guri", profile: "NEW" }]], "end"] };
  guri.call("PATCH /channels/:channel", { channel: "guri/emilia/a", goal: "OLD GOAL" }, { person: "emilia" });
  write(guri, "go", "guri/emilia/a");
  await until(() => provider.requests.length);
  guri.call("PATCH /channels/:channel", { channel: "guri/emilia/a", goal: "NEW GOAL" }, { person: "emilia" });
  await settle(guri);
  const [first, ...others] = provider.requests.map(({ system, tools, messages }) => JSON.stringify([system, tools, messages.slice(0, 2)]));
  expect(others).toEqual([first, first]);
  write(guri, "again", "guri/emilia/a");
  await settle(guri);
  expect(provider.requests.at(-1).system).toContain("NEW");
  expect(lastOf("again")).toContain("NEW GOAL");
  close(guri);
});

test("the paths that a plugin replaces to run the bots somewhere else know the channel, the bot and the person", async () => {
  const dir = createData();
  const seen = globalThis.placesForTests = [];
  const code = (name, rest) => `export const ${name} = (input, { bot, channel, starter, before }) => { globalThis.placesForTests.push(["${name}", bot, channel, starter]); ${rest} };`;
  addPlugin(dir, "far", [code("program", "return { output: '', code: 0 };"), code("wake", ""), code("place", "return { text: 'far', commands: 'far' };"), code("bash", "return before();")].join("\n"), { "program/run": "program", "agent/wake": "wake", "agent/place": "place", "bash/run": "bash" });
  const guri = createTwo(dir);
  provider.at = { "guri/emilia/a": [[["bash", { command: "ls" }]], "end"], "guri/emilia/b": [[["bash", { command: "ls" }]], "end"] };
  write(guri, "x", "guri/emilia/a");
  write(guri, "x", "guri/emilia/b");
  await settle(guri);
  for (const path of ["guri/emilia/a", "guri/emilia/b"]) {
    const here = seen.filter(([, , channel]) => channel === guri.channelId(path));
    expect(new Set(here.map(([name]) => name))).toEqual(new Set(["program", "wake", "place", "bash"]));
    expect(here.every(([, bot, , starter]) => bot === "guri" && starter === "emilia")).toBe(true);
  }
  close(guri);
});

test("what a bot gives another for two people are two turns", async () => {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.saveConfig(guri.config = { ...guri.config, channels: { "/": { ...guri.config.channels["/"], bots: ["guri", "helper"] } } });
  const channel = guri.channelId("terminal");
  const asked = ["emilia", "ana"].map((author) => guri.dispatch({ channel, author, content: { text: "hello" } }).id);
  for (const id of asked) guri.dispatch({ channel, author: "guri", content: { text: "@helper do it", sent: true, asked: id } });
  provider.requests = [];
  guri.pump();
  await settle(guri);
  expect(provider.requests).toHaveLength(2);
  close(guri);
});

test("a summary in the middle of a turn that answers two messages does not change what the provider gets before it", async () => {
  const guri = createTwo();
  const answer = wait();
  provider.at = { "guri/emilia/a": [answer.promise, [["compact", {}]], "SUMMARY", "end"] };
  write(guri, "hi", "guri/emilia/a");
  await until(() => provider.requests.length);
  write(guri, "one thing", "guri/emilia/a");
  write(guri, "and another", "guri/emilia/a");
  provider.requests = [];
  answer.resolve("hello");
  await settle(guri);
  expect(provider.requests).toHaveLength(3);
  const [first, , last] = provider.requests.map(({ system, messages }) => JSON.stringify([system, messages]));
  expect(last.startsWith(first.slice(0, -2))).toBe(true);
  close(guri);
});

test("a screen does not get what guri keeps of the other channels", async () => {
  const guri = createTwo();
  const answers = [wait(), wait()];
  provider.at = { "guri/emilia/a": [answers[0].promise], "guri/emilia/b": [answers[1].promise] };
  write(guri, "one", "guri/emilia/b");
  write(guri, "two", "guri/emilia/b");
  write(guri, "three", "guri/emilia/a");
  await until(() => provider.requests.length === 2);
  answers[0].resolve("done");
  await until(() => texts(guri, "guri/emilia/a").includes("done"));
  expect(guri.find("c.path = 'guri/emilia/a'").at(-1).content.open).toHaveLength(2);
  expect(seenBy(guri, "emilia").messages("true").map(({ content }) => Object.keys(content)).flat().filter((field) => !["text", "child"].includes(field))).toEqual([]);
  answers[1].resolve("fine");
  await settle(guri);
  close(guri);
});
