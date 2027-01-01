/** Where what the bots do runs: the places that there are, who chooses one, and that nothing goes to another one by itself. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { seenBy } from "../../src/rows.js";
import { offerOf } from "../../src/thread.js";
import { at, openBoat, turnOn } from "../boat.js";
import { isHere } from "../machine-files.js";
import { openMachine } from "../machine.js";
import { addPlugin, chatWith, client, close, createData, createGateway, createGuri, lastRead, provider, settle, until } from "../setup.js";

const ran = globalThis.ranForTests = [];
const FAR = `export const run = ({ env }, { person, starter, bot }) => { globalThis.ranForTests.push([bot, starter ?? person, env.GURI_COMMAND].join(" ")); if (globalThis.farFails) throw new Error("far is closed"); return { output: "from far", errors: "", code: 0 }; };
  export const place = () => ({ text: "Your commands run far away.", commands: "far away" });
  export const people = () => ["emilia", "ana"];`;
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
  expect([hostsOf("emilia").sort(), hostsOf("ana").sort()]).toEqual([["far", "near"], ["far", "near"]]);
  expect(await bash("near")).toBe("from here");
  expect(ran).toEqual([]);
  expect(provider.requests.at(-1).system).toContain("Your commands run near.");
  expect(await bash("far")).toBe("from far");
  expect(provider.requests.at(-1).system).toContain("Your commands run far away.");
  expect(await bash()).toBe("from far");
  setHost("near");
  expect(await bash()).toBe("from here");
  expect(await bash(undefined, undefined, "ana")).toBe("from here");
  expect(ran).toHaveLength(2);
});

test("a place that somebody cannot use is refused", async () => {
  createFar();
  guri.paths.set("host/near/people", { path: "host/near/people", run: () => ["emilia"] });
  await guri.hosts.readPeople();
  await expect(post("@guri run it", "near", "ana")).rejects.toThrow("ana has nothing in Near computer");
  await expect(post("@guri run it", "moon")).rejects.toThrow("moon is not there");
  expect(guri.find("m.author = 'ana'")).toEqual([]);
  await expect(guri.call("bash/run", { command: `touch ${mark()}` }, { bot: "guri", person: "ana", channel: guri.channelId("terminal"), host: "near" })).rejects.toThrow("ana has nothing in Near computer");
  await expect(guri.call("bash/run", { command: `touch ${mark()}` }, { bot: "guri", person: "emilia", starter: "ana", channel: guri.channelId("terminal"), host: "near" })).rejects.toThrow("ana has nothing in Near computer");
  expect(existsSync(mark())).toBe(false);
});

test("when a place fails, or its key is missing, nothing runs in another one", async () => {
  createFar(createGuri, { ...FACTS, "host/far/run": { ...FACTS["host/far/run"], key: { name: "far-key", title: "key of far" } } });
  await expect(post("@guri run it", "far")).rejects.toThrow("Far server cannot be used now: the key of far is missing");
  guri.keys["far-key"] = "x";
  globalThis.farFails = true;
  expect(await bash("far")).toBe("Error: far is closed");
  expect(existsSync(mark())).toBe(false);
});

test("what waited for a place that is not there anymore does not run", async () => {
  createFar();
  const first = Promise.withResolvers();
  provider.answers = [first.promise, [["bash", { command: `touch ${mark()}` }]], "done"];
  await post("@guri wait", "far");
  await until(() => provider.requests.length);
  await post("@guri run it", "far");
  setFar(undefined);
  first.resolve("done");
  await settle(guri);
  expect(lastRead()).toContain("far is not there anymore, so nothing runs");
  expect(existsSync(mark())).toBe(false);
});

test("a chat that a person opens runs in the place that they chose", async () => {
  createFar();
  provider.answers = [[["bash", { command: "echo from here" }]], "done", [["bash", { command: "echo from here" }]], "done"];
  for (const [channel, host] of [["@guri/one", "near"], ["@guri/two", undefined]]) {
    await guri.call("POST /channels", { channel, goal: "it is done", host }, { person: "emilia", screen: {} });
    await settle(guri);
  }
  expect(ran).toEqual(["guri emilia echo from here"]);
  expect([progressOf("one").host, progressOf("two").host]).toEqual(["Near computer", "Far server"]);
  expect(() => guri.call("POST /channels", { channel: "@guri/three", goal: "it is done", host: "moon" }, { person: "emilia", screen: {} })).toThrow("moon is not there");
  expect(guri.exists("guri/emilia/three")).toBe(false);
});

test("messages for two places are two turns", async () => {
  createFar();
  const first = Promise.withResolvers();
  provider.answers = [first.promise, [["bash", { command: "echo from here" }]], "one", [["bash", { command: "echo two" }]], "two"];
  await post("@guri wait", "far");
  await until(() => provider.requests.length);
  await post("@guri run this", "near");
  await post("@guri run that", "far");
  first.resolve("done");
  await until(() => provider.requests.length === 5);
  await settle(guri);
  expect(ran).toEqual(["guri emilia echo two"]);
});

test("a chat runs where who opens it says, or where it is itself, and says it", async () => {
  createFar();
  provider.at = { "guri/emilia/one": ["done"], "guri/emilia/two": ["done"] };
  const open = (name, host) => chatWith({ goal: "it is done", text: "do it", name, host });
  provider.answers = [[open("one", "far"), open("two")], "sent"];
  await post("do it", "near", "emilia", "guri/emilia");
  await settle(guri);
  expect([progressOf("one").host, progressOf("two").host]).toEqual(["Far server", "Near computer"]);
});

test("what a chat sends goes back to where it was opened, and what is written in it goes on where it is", async () => {
  createFar();
  provider.at = { "guri/emilia/one": [[["bash", { command: "in the chat" }]], [["call", { path: "POST /messages", input: JSON.stringify({ channel: "guri/emilia", text: "look at it" }) }]], "sent", [["bash", { command: "more" }]], "done", [["bash", { command: "again" }]], "done"] };
  provider.answers = [[chatWith({ goal: "it is done", text: "do it", name: "one", host: "far" })], "sent", [["bash", { command: `touch ${mark()}` }]], [["call", { path: "POST /messages", input: JSON.stringify({ channel: "guri/emilia/one", text: "go on" }) }]], "sent"];
  await post("do it", "near", "emilia", "guri/emilia");
  await until(() => existsSync(mark()));
  await settle(guri);
  expect(ran).toEqual(["guri emilia in the chat", "guri emilia more"]);
  setHost("near");
  await post("once more", undefined, "emilia", "guri/emilia/one");
  await settle(guri);
  expect(ran).toEqual(["guri emilia in the chat", "guri emilia more", "guri emilia again"]);
});

test("the settings have it, and what screens get says it, only when there is something to choose", async () => {
  createFar(createGateway);
  const me = await client(guri).login("emilia");
  const option = async () => (await me.ask("GET /settings")).sections.flatMap(({ groups }) => groups.flatMap(({ options }) => options)).find(({ name }) => name === "default.host");
  const channel = () => seenBy(guri, "emilia").rows.channel.find(({ name }) => name === "#terminal");
  expect(await option()).toMatchObject({ title: "Where agents run their commands", value: "far", choices: expect.arrayContaining([{ value: "far", title: "Far server" }, { value: "near", title: "Near computer" }]) });
  await me.ask("PATCH /config", { host: "near" });
  expect([(await option()).value, channel().host]).toEqual(["near", "near"]);
  await expect(me.ask("PATCH /config", { host: "moon" })).rejects.toThrow("far");
  setFar(undefined);
  expect([await option(), channel().host]).toEqual([undefined, undefined]);
  guri.close();
});

test("Auto goes where it can run, and nowhere without a place", async () => {
  createFar();
  expect(guri.hosts.choose("auto", "emilia", { id: guri.channelId("terminal"), path: "/terminal/" })).toBe("far");
  setFar(undefined);
  guri.paths.delete("host/near/run");
  expect(guri.hosts.choose("auto", "ana", { id: guri.channelId("terminal"), path: "/terminal/" })).toBeUndefined();
});

const PAID = { ...FACTS, "host/far/run": { ...FACTS["host/far/run"], key: { name: "far-key", title: "key of far" } } };
/** With a computer of guri in each place, for emilia. The far one goes before when nothing else decides. */
function createBoth(facts = FACTS) {
  createFar(createGuri, facts);
  guri.keys["far-key"] = "x";
  guri.create("sales", "emilia");
  guri.machines = ["far", "near"].map((host) => ({ bot: "guri", channel: guri.channelId("terminal"), person: "emilia", state: "asleep", at: 1, host }));
}
const autoIn = (channel, person = "emilia") => guri.hosts.choose("auto", person, { id: guri.channelId(channel), path: channel });

test("Auto goes where the last tool of an agent of that conversation ran, for that person, while its computer is there", async () => {
  createBoth();
  expect(autoIn("terminal")).toBe("far");
  await bash("near");
  expect([autoIn("terminal"), autoIn("sales"), autoIn("terminal", "ana")]).toEqual(["near", "far", "far"]);
  await bash("far", "x", "ana"); // what runs for another person changes nothing
  expect(autoIn("terminal")).toBe("near");
  await bash("far");
  expect(autoIn("terminal")).toBe("far");
  await bash("near");
  guri.machines.pop();
  expect(autoIn("terminal")).toBe("far");
});

test("Auto takes the computer of a person after the other places, if the agents did not work there", async () => {
  createBoth({ ...FACTS, "host/far/people": { function: "people", help: "who has one", when: "far" } });
  guri.saveConfig(guri.config = { ...guri.config, defaults: { ...guri.config.defaults, in_machine: "commands" } });
  await guri.hosts.readPeople();
  expect([autoIn("terminal"), autoIn("terminal", "ana")]).toEqual(["near", "near"]);
  await bash("far");
  expect(autoIn("terminal")).toBe("far");
});

test("a tool that did not run in the computer does not count for Auto", async () => {
  createBoth();
  await bash("near");
  globalThis.farFails = true;
  await bash("far");
  provider.answers = [[["call", { path: "GET /channels", input: "{}" }]], "done"];
  await post("@guri look", "far");
  await settle(guri);
  expect(autoIn("terminal")).toBe("near");
});

test("a paid machine that only talked is not chosen", async () => {
  createBoth(PAID);
  provider.answers = ["hello"];
  await post("@guri hello", "far");
  await settle(guri);
  expect([autoIn("terminal"), autoIn("terminal", "ana")]).toEqual(["near", "near"]);
});

test("Auto takes one that is free before one that costs, also where the agents worked", async () => {
  createBoth(PAID);
  await bash("far");
  expect(autoIn("terminal")).toBe("near");
  guri.paths.delete("host/near/run");
  expect(autoIn("terminal")).toBe("far");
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

test("with no place that can be used nothing runs, it answers, and says it once with the way to the settings", async () => {
  createFar(createGuri, { "host/shut/run": { ...FACTS["host/far/run"], title: "Shut server", key: { name: "shut-key", title: "key of shut" } }, "host/shut/place": FACTS["host/far/place"] });
  guri.paths.delete("host/near/run");
  setHost("shut");
  expect(await bash()).toContain("Shut server cannot be used now");
  provider.answers = ["hello"];
  await post("@guri hello");
  await settle(guri);
  expect([lastRead().includes("hello"), existsSync(mark()), ran]).toEqual([true, false, []]);
  const [notice, ...more] = guri.find("m.content ->> '$.nowhere' IS NOT NULL");
  expect([offerOf(notice), more]).toEqual([{ text: "Open Computers", settings: "machines" }, []]);
  guri.attention.setLevel("emilia", notice.channel, "all");
  expect(guri.attention.reasonFor("emilia", notice)).toBeUndefined();
  expect(guri.find("m.content ->> '$.host' IS NOT NULL").at(-1).content.host).toBe("shut");
  expect(said()).toContain("cannot run commands, as Shut server cannot be used now: the key of shut is missing, and there is no other place");
});

test("with no place it is said again if one worked in between, and to each person", async () => {
  createFar();
  guri.paths.delete("host/near/run");
  const notices = async (person) => {
    await post("@guri hello", undefined, person);
    await settle(guri);
    return said().filter((text) => text.startsWith("cannot run commands")).length;
  };
  const turn = (far) => { setFar(far); guri.paths.delete("host/near/run"); };
  expect(await notices("emilia")).toBe(0);
  turn(undefined);
  expect([await notices("emilia"), await notices("emilia"), await notices("ana"), await notices("emilia")]).toEqual([1, 1, 2, 2]);
  turn({});
  expect(await notices("emilia")).toBe(2);
  turn(undefined);
  expect([await notices("ana"), await notices("emilia"), await notices("emilia")]).toEqual([2, 3, 3]);
});

test("what was saved for a place that does not exist takes what Auto takes", async () => {
  createFar();
  provider.answers = [[["bash", { command: "echo old" }]], "done"];
  guri.dispatch({ channel: guri.channelId("terminal"), author: "emilia", content: { text: "@guri run it", host: "here" } });
  guri.pump();
  await until(() => ran.length);
  await settle(guri);
  expect(ran).toEqual(["guri emilia echo old"]);
});

test("the computer of the gateway is for everybody but the guests, and each one only gets their own place", async () => {
  guri = createGuri();
  const machine = openMachine((await guri.plugins.load("machine")).LINUX);
  guri.saveConfig(guri.config = { ...guri.config, plugins: { ...guri.config.plugins, machine: {} } });
  guri.readPaths();
  guri.paths.delete("host/near/run");
  await guri.hosts.readPeople();
  expect([guri.hosts.usual("emilia"), guri.hosts.usual("ana")]).toEqual(["machine", "machine"]);
  const runs = async (person, script) => (await guri.call("program/run", { command: ["/bin/sh", "-c", `cd && ${script}`], seconds: 20, own: true }, at(guri, "guri", "terminal", person))).output;
  await runs("emilia", "echo hers > note");
  expect(await runs("ana", "ls; echo theirs > note")).toBe("");
  expect([await runs("emilia", "cat note"), await runs("ana", "cat note")]).toEqual(["hers\n", "theirs\n"]);

  const both = ["emilia", "ana"].map((person) => runs(person, "sleep 2"));
  await until(() => guri.machines.length === 2, "the two run");
  const seen = (person) => seenBy(guri, person).rows.channel.find(({ name }) => name === "#terminal").machines.length;
  expect([seen("emilia"), seen("ana")]).toEqual([1, 1]);
  await Promise.all(both);

  guri.people.give("ana", "guest", "emilia");
  await expect(runs("ana", "true")).rejects.toThrow("only a member");
  machine.close();
});

test.skipIf(!isHere)("this computer is a place, and the one of Auto before one that costs, with what config.json still says of one that is gone", async () => {
  const boat = openBoat();
  guri = turnOn(boat);
  guri.saveConfig(guri.config = { ...guri.config, plugins: { ...guri.config.plugins, machine: {}, containers: {} }, defaults: { ...guri.config.defaults, host: "containers" } });
  guri.readPaths();
  guri.paths.delete("host/near/run");
  await guri.hosts.readPeople();
  const { nameHere } = await guri.plugins.load("machine");
  expect(guri.hosts.of("emilia").map(({ name, title, missing }) => [name, title, Boolean(missing)])).toEqual([["boat", "Boat", false], ["machine", nameHere(), false]]);
  expect([autoIn("terminal"), guri.hosts.usual("emilia"), guri.hosts.instead("emilia")]).toEqual(["machine", "machine", undefined]);
  expect(seenBy(guri, "emilia").rows.channel.find(({ name }) => name === "#terminal").host).toBe("machine");
  expect(JSON.stringify(await guri.call("GET /settings", {}, { person: "emilia" }))).toContain(nameHere());
  boat.close();
});

test("a turn does not wait for a machine that is not made yet, which is made meanwhile", async () => {
  const ways = globalThis.waysForTests = { made: false, woken: 0, turns: 0 };
  const dir = createData();
  addPlugin(dir, "far", `${FAR}
    const ways = globalThis.waysForTests;
    export const made = () => ways.made;
    export const wake = () => new Promise(() => { ways.woken++; });
    export const turn = () => { ways.turns++; throw Object.assign(new Error("no turn here"), { fatal: true }); };`, { ...FACTS, ...Object.fromEntries(["made", "wake", "turn"].map((name) => [`host/far/${name}`, { function: name, help: "for the tests", when: "far" }])) });
  guri = createGuri(dir);
  setFar({});
  guri.saveConfig(guri.config = { ...guri.config, defaults: { ...guri.config.defaults, in_machine: "agent" } });
  provider.answers = ["hello"];
  await post("@guri hello", "far");
  await settle(guri);
  expect([ways.woken, ways.turns, lastRead(guri)]).toEqual([1, 0, expect.anything()]);
  expect(guri.find("m.author = 'guri'").at(-1).content.text).toBe("hello");
  ways.made = true;
  await post("@guri hello", "far");
  await until(() => ways.turns);
});
