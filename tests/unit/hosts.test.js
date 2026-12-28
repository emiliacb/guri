/** Where what the bots do runs: the places that there are, who chooses one, and that nothing goes to another one by itself. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { seenBy } from "../../src/rows.js";
import { addPlugin, chatWith, client, close, createData, createGateway, createGuri, lastRead, provider, settle, until } from "../setup.js";

const ran = globalThis.ranForTests = [];
const FAR = `export const run = ({ command }, { person, starter, bot }) => { globalThis.ranForTests.push([bot, starter ?? person, command.at(-1).split("\\n").at(-1)].join(" ")); if (globalThis.farFails) throw new Error("far is closed"); return { output: "from far", errors: "", code: 0 }; };
  export const place = () => ({ text: "Your commands run far away.", commands: "far away" });`;
const FACTS = { "host/far/run": { function: "run", title: "Far server", help: "run it far", when: "far" }, "host/far/place": { function: "place", help: "how far is", when: "far" } };

let guri;
beforeEach(() => { ran.length = 0; globalThis.farFails = false; });
afterEach(() => close(guri));

/** With another place, which is there if config.json has its name. */
function createFar(create = createGuri, facts = FACTS) {
  const dir = createData();
  addPlugin(dir, "far", FAR, facts);
  guri = create(dir);
  setFar({});
  return guri;
}
function setFar(far) {
  guri.saveConfig(guri.config = { ...guri.config, plugins: { ...guri.config.plugins, far } });
  guri.readPaths();
}
const setHost = (host) => guri.saveConfig(guri.config = { ...guri.config, defaults: { ...guri.config.defaults, host } });
const post = async (text, host, person = "emilia", channel = "terminal") => guri.call("POST /messages", { channel, text, host }, { person });
const mark = () => join(guri.dir, "mark");
/** What the bot reads of a command, asked with a host or without one. */
async function bash(host, command = `touch ${mark()}; echo from here`, person) {
  provider.answers = [[["bash", { command }]], "done"];
  await post("@guri run it", host, person);
  await settle(guri);
  return provider.requests.at(-1).messages.at(-1).content[0].content;
}
const hostsOf = (person) => seenBy(guri, person).rows.agent.find(({ name }) => name === person).hosts.map(({ name }) => name);
const progressOf = (name) => guri.chats.rowOf(guri.channelId(`guri/emilia/${name}`));

test("a person chooses where each message runs, and without it a plugin goes first", async () => {
  createFar();
  expect([hostsOf("emilia").sort(), hostsOf("ana")]).toEqual([["far", "here"], ["far"]]);
  expect(await bash("here")).toBe("from here");
  expect(ran).toEqual([]);
  expect(provider.requests.at(-1).system).toContain("Your code is in");
  expect(await bash("far")).toBe("from far");
  expect(provider.requests.at(-1).system).toContain("Your commands run far away.");
  expect(await bash()).toBe("from far");
  setHost("here");
  expect(await bash()).toBe("from here");
  expect(await bash(undefined, "x", "ana")).toBe("from far"); // the one of the settings is not for ana
  expect(ran).toHaveLength(3);
});

test("a place that somebody cannot use is refused, and nobody but the owner gets the computer of the gateway", async () => {
  createFar();
  await expect(post("@guri run it", "here", "ana")).rejects.toThrow("only emilia can use");
  await expect(post("@guri run it", "moon")).rejects.toThrow("moon is not there");
  expect(guri.find("m.author = 'ana'")).toEqual([]);
  await expect(guri.call("bash/run", { command: `touch ${mark()}` }, { bot: "guri", person: "ana", channel: guri.channelId("terminal"), host: "here" })).rejects.toThrow("only emilia can use");
  await expect(guri.call("bash/run", { command: `touch ${mark()}` }, { bot: "guri", person: "emilia", starter: "ana", channel: guri.channelId("terminal"), host: "here" })).rejects.toThrow("only emilia can use");
  expect(existsSync(mark())).toBe(false);
});

test("when a place fails, or its key is missing, nothing runs in another one", async () => {
  createFar(createGuri, { ...FACTS, "host/far/run": { ...FACTS["host/far/run"], key: { name: "far-key", title: "key of far" } } });
  await expect(post("@guri run it", "far")).rejects.toThrow("Far server cannot be used now: the key of far is missing");
  expect(await bash()).toContain("key of far is missing");
  guri.keys["far-key"] = "x";
  globalThis.farFails = true;
  expect(await bash("far")).toBe("Error: far is closed");
  expect(existsSync(mark())).toBe(false);
});

test("what waited for a place that is not there anymore does not run, and the person is told", async () => {
  createFar();
  const notices = [];
  guri.onNotice = (_, text) => notices.push(text);
  const first = Promise.withResolvers();
  provider.answers = [first.promise, [["bash", { command: `touch ${mark()}` }]], "done"];
  await post("@guri wait", "far");
  await until(() => provider.requests.length);
  await post("@guri run it", "far");
  setFar(undefined);
  first.resolve("done");
  await settle(guri);
  expect(lastRead()).toContain("far is not there anymore, so nothing runs");
  expect(notices.join()).toContain("far is not there anymore, so nothing runs. Choose another place to run it");
  expect(existsSync(mark())).toBe(false);
  setHost("far"); // the one of the settings neither
  expect(await bash()).toContain("far is not there anymore");
  expect(existsSync(mark())).toBe(false);
});

test("turning a plugin off sends nothing to the computer of the gateway until the person chooses it", async () => {
  createFar();
  const notices = [];
  guri.onNotice = (_, text) => notices.push(text);
  const host = () => seenBy(guri, "emilia").rows.channel.find(({ name }) => name === "#terminal").host;
  expect(await bash()).toBe("from far");
  setFar(undefined);
  expect(host()).toBe("far"); // so there is something to choose
  expect(await bash()).toContain("far is not there anymore");
  expect(notices.join()).toContain("Choose another place to run it");
  const { dir } = guri;
  close(guri);
  guri = createGuri(dir);
  expect(await bash()).toContain("far is not there anymore"); // also after it opens again
  expect(existsSync(mark())).toBe(false);
  expect(await bash("here")).toBe("from here");
  expect(host()).toBeUndefined();
  expect(await bash()).toBe("from here");
});

test("a chat that a person opens runs in the place that they chose", async () => {
  createFar();
  provider.answers = [[["bash", { command: "echo from here" }]], "done", [["bash", { command: "echo from here" }]], "done"];
  for (const [channel, host] of [["@guri/one", "here"], ["@guri/two", undefined]]) {
    await guri.call("POST /channels", { channel, goal: "it is done", host }, { person: "emilia", screen: {} });
    await settle(guri);
  }
  expect(ran).toEqual(["guri emilia echo from here"]);
  expect([progressOf("one").host, progressOf("two").host]).toEqual(["Gateway computer", "Far server"]);
  expect(() => guri.call("POST /channels", { channel: "@guri/three", goal: "it is done", host: "moon" }, { person: "emilia", screen: {} })).toThrow("moon is not there");
  expect(guri.exists("guri/emilia/three")).toBe(false);
});

test("messages for two places are two turns", async () => {
  createFar();
  const first = Promise.withResolvers();
  provider.answers = [first.promise, [["bash", { command: "echo from here" }]], "one", [["bash", { command: "echo two" }]], "two"];
  await post("@guri wait", "far");
  await until(() => provider.requests.length);
  await post("@guri run this", "here");
  await post("@guri run that", "far");
  first.resolve("done");
  await until(() => provider.requests.length === 5);
  await settle(guri);
  expect(ran).toEqual(["guri emilia echo two"]);
});

test("a chat runs where who opens it says, or where it is itself, and says it", async () => {
  createFar();
  provider.at = { "guri/emilia/one": ["done"], "guri/emilia/two": ["done"], "guri/emilia/three": [[["bash", { command: "echo from here" }]], "done"] };
  const open = (name, host) => chatWith({ goal: "it is done", text: "do it", name, host });
  provider.answers = [[open("one", "far"), open("two")], "sent"];
  await post("do it", "here", "emilia", "guri/emilia");
  await settle(guri);
  expect([progressOf("one").host, progressOf("two").host]).toEqual(["Far server", "Gateway computer"]);

  provider.answers = [[open("three", "here"), open("four", "moon")], "sent"];
  await post("do it", "far", "emilia", "guri/emilia");
  await settle(guri);
  expect(JSON.stringify(provider.requests.map(({ messages }) => messages))).toContain("you do not run in Gateway computer, so only the person can ask for something there");
  expect(guri.exists("guri/emilia/three") || guri.exists("guri/emilia/four")).toBe(false);
});

test("a bot that is somewhere else does not change what is asked for in the computer of the gateway", async () => {
  createFar();
  const { id } = await post("@guri hello", "here");
  await settle(guri);
  provider.answers = [[["call", { path: "PATCH /messages/:id", input: JSON.stringify({ id, text: "@guri something else" }) }]], "done"];
  await post("@guri change it", "far");
  await settle(guri);
  expect(lastRead()).toContain("you do not run in Gateway computer");
  expect(guri.find("m.id = ?", id)[0].content.text).toBe("@guri hello");
});

test("what a chat sends goes back to where it was opened, and what is written in it goes on where it is", async () => {
  createFar();
  provider.at = { "guri/emilia/one": [[["bash", { command: "in the chat" }]], [["call", { path: "POST /messages", input: JSON.stringify({ channel: "guri/emilia", text: "look at it" }) }]], "sent", [["bash", { command: "more" }]], "done", [["bash", { command: "again" }]], "done"] };
  provider.answers = [[chatWith({ goal: "it is done", text: "do it", name: "one", host: "far" })], "sent", [["bash", { command: `touch ${mark()}` }]], [["call", { path: "POST /messages", input: JSON.stringify({ channel: "guri/emilia/one", text: "go on" }) }]], "sent"];
  await post("do it", "here", "emilia", "guri/emilia");
  await until(() => existsSync(mark()));
  await settle(guri);
  expect(ran).toEqual(["guri emilia in the chat", "guri emilia more"]);
  setHost("here");
  await post("once more", undefined, "emilia", "guri/emilia/one");
  await settle(guri);
  expect(ran).toEqual(["guri emilia in the chat", "guri emilia more", "guri emilia again"]);
});

test("the settings have it, and what screens get says it, only when there is something to choose", async () => {
  createFar(createGateway);
  const me = await client(guri).login("emilia");
  const option = async () => (await me.ask("GET /settings")).sections.flatMap(({ groups }) => groups.flatMap(({ options }) => options)).find(({ name }) => name === "default.host");
  const channel = () => seenBy(guri, "emilia").rows.channel.find(({ name }) => name === "#terminal");
  expect(await option()).toMatchObject({ title: "Where agents run their commands", value: "far", choices: expect.arrayContaining([{ value: "far", title: "Far server" }, { value: "here", title: "Gateway computer" }]) });
  await me.ask("PATCH /config", { host: "here" });
  expect([(await option()).value, channel().host]).toEqual(["here", "here"]);
  await expect(me.ask("PATCH /config", { host: "moon" })).rejects.toThrow("far");
  setFar(undefined);
  expect([await option(), channel().host]).toEqual([undefined, undefined]);
  guri.close();
});

test("Auto goes where it can run, and to the computer of the gateway only when no plugin adds a place", async () => {
  createFar();
  expect(guri.hosts.choose("auto", "emilia", { id: guri.channelId("terminal"), path: "/terminal/" })).toBe("far");
  setFar(undefined);
  expect(() => guri.hosts.choose("auto", "ana", { id: guri.channelId("terminal"), path: "/terminal/" })).toThrow("only emilia");
});

const said = () => guri.find("m.content ->> '$.system' IS NOT NULL").map(({ content }) => content.text);

test("a place of the settings that cannot be used gives way to another one of a plugin, and the conversation says why", async () => {
  createFar(createGuri, { ...FACTS, "host/shut/run": { ...FACTS["host/far/run"], title: "Shut server", key: { name: "shut-key", title: "key of shut" } } });
  setHost("shut");
  provider.answers = ["done"];
  await post("@guri run it");
  await settle(guri);
  expect(guri.find("m.content ->> '$.host' IS NOT NULL").at(-1).content.host).toBe("far");
  expect(said()).toContain("runs in Far server, as Shut server cannot be used now: the key of shut is missing");
});

test("with no other one it never goes to the computer of the gateway, and says that nothing runs", async () => {
  createFar(createGuri, { "host/shut/run": { ...FACTS["host/far/run"], title: "Shut server", key: { name: "shut-key", title: "key of shut" } }, "host/shut/place": FACTS["host/far/place"] });
  setHost("shut");
  provider.answers = [[["bash", { command: "echo never" }]], "done"];
  await post("@guri run it");
  await settle(guri);
  expect(guri.find("m.content ->> '$.host' IS NOT NULL").at(-1).content.host).toBe("shut");
  expect(said()).toContain("cannot run commands, as Shut server cannot be used now: the key of shut is missing, and there is no other place");
});
