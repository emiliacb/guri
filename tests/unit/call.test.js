import { expect, test } from "bun:test";
import { createChats } from "../../src/chats.js";
import { seenBy } from "../../src/rows.js";
import { chatWith, close, createGuri, lastRead, provider, say } from "../setup.js";

const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];

test("a bot opens subchannels as itself, each one with a goal and what to do", async () => {
  const guri = createGuri();
  provider.at = { "guri/emilia/one": ["a tree"] };
  provider.answers.push([call("POST /channels", { channel: "@guri/one" }), chatWith({ name: "one", goal: "it is drawn", text: "draw it" })], "done");
  expect(await say(guri, "do it", "@guri")).toBe("done");
  expect(JSON.stringify(provider.requests.map(({ messages }) => messages))).toContain("guri/emilia/one is inside another channel, so it needs a goal");
  const inside = guri.find("c.path = ?", "guri/emilia/one").filter((row) => row.content.text);
  expect(inside.map((row) => [row.author, row.content.text])).toEqual([["guri", "draw it"], ["guri", "a tree"]]);
  expect(guri.find("m.content ->> '$.child' IS NOT NULL")[0].author).toBe("guri");
  expect(guri.stateOf("guri", guri.channelId("guri/emilia")).turn).toEqual([]);
  close(guri);
});

test("a 👍 from a bot wakes nobody", () => {
  const guri = createGuri();
  const path = "guri/emilia";
  expect(guri.asks("guri", { author: "guri", person: false, path, content: { text: "👍", sent: true } })).toBe(false);
  close(guri);
});

test("call reaches the paths of a bot, and not the ones of a person or of the code", async () => {
  const guri = createGuri();
  const refused = ["model/ask", "provider/mine/account", "PUT /agents/:name/accounts/:model", "GET /events", "POST /sessions", "path/call", "nothing"];
  provider.answers.push([...refused.map((path) => call(path, {})), call("bash/run", {}), call("bash/run", { command: "echo FROM-CALL" })], "done");
  await say(guri, "do it", "@guri");
  expect(lastRead().match(/Error: path can be/g)).toHaveLength(refused.length);
  expect(lastRead()).toContain('\\"command\\" is missing');
  expect(lastRead()).toContain("FROM-CALL");
  close(guri);
});

test("a bot reaches only the channels that everybody there can read, and moves the screen only with move", async () => {
  const guri = createGuri();
  guri.create("hidden", "emilia");
  guri.config.channels.hidden = { private: true };
  guri.saveConfig(guri.config);
  provider.answers.push([call("PATCH /channels/:channel", { channel: "hidden", goal: "x" }), call("POST /messages", { channel: "hidden", text: "x" }), call("POST /channels", { channel: "terminal/a", goal: "it is drawn" }), call("POST /channels", { channel: "terminal/b", goal: "it is drawn", move: true }), call("POST /messages", { channel: "terminal", text: "x" })], "done");
  await say(guri, "@guri do it");
  expect(lastRead().match(/you cannot use hidden here/g)).toHaveLength(2);
  expect(lastRead()).toContain("Created terminal/a.");
  expect(guri.exists("terminal/b")).toBe(false);
  expect(lastRead()).toContain("they are not looking at this channel");
  expect(lastRead()).toContain("to write in this channel just answer");
  close(guri);
});

test("a channel that a bot makes inside another needs a goal, wherever it is, and one of a person does not", async () => {
  const guri = createGuri();
  const post = (input) => call("POST /channels", input);
  provider.answers.push([post({ channel: "terminal/a" }), post({ channel: "#terminal/b", goal: " " }), post({ channel: "trip" }), post({ channel: "terminal/c", goal: "it is sold" }), call("PATCH /channels/:channel", { channel: "terminal/c", goal: "" })], "done");
  await say(guri, "@guri do it");
  expect(lastRead().match(/needs a goal: send in goal/g)).toHaveLength(2);
  expect(lastRead()).toContain("only a person can leave terminal/c without a goal");
  expect(["terminal/a", "terminal/b", "trip", "terminal/c"].map(guri.exists)).toEqual([false, false, true, true]);
  expect(guri.channelRows().find(({ path }) => path === "terminal/c").goal).toBe("it is sold");

  const person = { person: "emilia", screen: {} };
  const { join } = await guri.call("POST /channels", { channel: "terminal/a" }, person);
  expect(guri.channelPath(join)).toBe("terminal/a");
  const byBots = seenBy(guri, "emilia").rows.channel.filter(({ byBot }) => byBot).map(({ path }) => path);
  expect(byBots).toEqual(["terminal/c"]);
  expect(createChats(guri).isByBot(guri.channelId("terminal/c"))).toBe(true); // after the gateway opens again
  await guri.call("PATCH /channels/:channel", { channel: "terminal/c", goal: "" }, person);
  expect(guri.channelRows().find(({ path }) => path === "terminal/c").goal).toBeFalsy();
  close(guri);
});

test("a chat that a bot gave itself cannot send another one", async () => {
  const guri = createGuri();
  guri.channelId("guri/emilia/one");
  provider.at = { "guri/emilia/one": [[call("POST /messages", { channel: "guri/emilia", text: "again" })], "end"] };
  provider.answers.push([call("POST /messages", { channel: "@guri/one", text: "go" })], "sent");
  await say(guri, "do it", "@guri");
  expect(JSON.stringify(provider.requests.map(({ messages }) => messages))).toContain("what you sent yourself cannot send another one");
  close(guri);
});

test("a bot does not read a private channel inside the one where it answers", async () => {
  const guri = createGuri();
  for (const path of ["terminal/secret", "terminal/open"]) guri.create(path, "emilia");
  guri.channelId("guri/emilia/one");
  guri.config.channels["terminal/secret"] = { private: true };
  guri.saveConfig(guri.config);
  await say(guri, "HIDDEN", "terminal/secret");
  await say(guri, "PUBLIC", "terminal/open");
  const read = (channel) => [["read", { channel }], call("GET /messages", { channel })];
  const results = () => provider.requests.at(-1).messages.at(-1).content.map(({ content }) => content);

  provider.answers.push([...read("terminal/secret"), ...read("terminal/open")], "done");
  await say(guri, "@guri read them", "terminal", "ana");
  expect(results().slice(0, 2)).toEqual(Array(2).fill("Error: you cannot use terminal/secret here"));
  for (const text of results().slice(2)) expect(text).toContain("PUBLIC");
  provider.answers.push([call("POST /messages", { channel: "@guri/one", text: "PRIVATE TASK" })], "sent", "did it");
  await say(guri, "do it", "@guri");
  provider.answers.push(read("@guri/one"), "done");
  await say(guri, "read it", "@guri");
  for (const text of results()) expect(text).toContain("PRIVATE TASK");
  close(guri);
});
