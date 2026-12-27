/** The chats that an agent archives, when the person who asked for them does not want them anymore. */
import { expect, test } from "bun:test";
import { seenBy } from "../../src/rows.js";
import { chatWith, close, createGuri, lastRead, provider, settle } from "../setup.js";

const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
const write = (guri, text, channel = "terminal", author = "emilia") => guri.send(text, { channel, author });
const texts = (guri, path, person = "emilia") => seenBy(guri, person).messages("c.path = ?", path).map(({ content }) => content.text);
const rowOf = (guri, path, person = "emilia") => seenBy(guri, person).rows.channel.find((row) => row.path === path);
const progressOf = (guri, path, person) => rowOf(guri, path, person)?.progress;
const idOf = (guri, path) => guri.channelId(path);
const person = { person: "emilia" };
const send = (channel, text) => call("POST /messages", { channel, text });
/** settle() would wait for the ones that never answer. */
const rest = () => Bun.sleep(100);

/** With helper, another bot, in #terminal. */
function create(dir) {
  const guri = createGuri(dir);
  if (!guri.agent("helper")) guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.saveConfig(guri.config = { ...guri.config, channels: { "/": { ...guri.config.channels["/"], bots: ["guri", "helper"] } } });
  return guri;
}
/** Writes to guri, which opens chats and ends its turn. */
async function open(guri, chats, { channel = "terminal", author = "emilia" } = {}) {
  provider.at[channel] = [chats.map((chat) => chatWith({ agent: "helper", text: `do ${chat.name}`, goal: `${chat.name} is there`, ...chat })), "I asked for it", ...(provider.at[channel] ?? [])];
  write(guri, "@guri do it", channel, author);
  await rest();
}

test("an agent cancels a chain that it opened when the person asks, none of it starts, and only the person opens it again", async () => {
  const guri = create();
  provider.at = { "helper/emilia/one": ["Is it like this?", "back"], "helper/emilia/busy": [new Promise(() => {})] };
  await open(guri, [{ name: "one" }, { name: "busy" }]);
  const id = (name) => idOf(guri, `helper/emilia/${name}`);
  await open(guri, [{ name: "two", waits: [id("one"), id("busy")] }]);
  await open(guri, [{ name: "three", waits: [id("two")] }]);
  guri.call("PATCH /channels/:channel", { channel: id("one"), status: "done" }, person); // what waits for it could go on
  const ids = ["one", "busy", "two", "three"].map(id);

  provider.requests = [];
  provider.at.terminal = [[call("GET /channels", {})], [call("POST /channels/:channel/archive", { channel: ids })], "cancelled"];
  write(guri, "@guri cancel them");
  await settle(guri);
  const rows = JSON.parse(provider.requests[1].messages.at(-1).content[0].content).channels.filter(({ progress }) => progress);
  expect(rows.map(({ id, progress }) => [id, progress.state, progress.waits]).sort(([a], [b]) => a - b)).toEqual([[ids[0], "done", []], [ids[1], "working", []], [ids[2], "todo", [ids[0], ids[1]]], [ids[3], "todo", [ids[2]]]]);
  expect(lastRead()).toContain("Archived.");
  expect(provider.requests).toHaveLength(3); // the three of this turn
  for (const name of ["one", "busy", "two", "three"]) expect([name, progressOf(guri, `helper/emilia/${name}`)]).toMatchObject([name, { state: "archived", step: "by guri" }]);
  expect(guri.logOf("channels", ids[3])).toEqual([{ at: expect.any(Number), by: "guri", was: { archived: false } }]);
  expect(rowOf(guri, "helper/emilia/busy").failed).toBe(0); // the person asked for it

  write(guri, "go on", "helper/emilia/one");
  await settle(guri);
  expect(progressOf(guri, "helper/emilia/one")).toMatchObject({ state: "done" }); // it was, before the agent put it away
  expect(progressOf(guri, "helper/emilia/two").state).toBe("archived");
  close(guri);
});

test("an agent only archives what it opened for the person who asks, all or nothing", async () => {
  const guri = create();
  provider.at = { "helper/emilia/big": [[chatWith({ agent: "helper", goal: "part", text: "a part", name: "part" })], "on its way"], "helper/emilia/part": ["Which part?"] };
  await open(guri, [{ name: "mine" }, { name: "big" }]);
  await open(guri, [{ name: "hers" }], { author: "ana" });
  guri.create("@guri/trip", "emilia", "emilia", "it is booked");
  await settle(guri);
  const mine = idOf(guri, "helper/emilia/mine");
  const others = ["helper/emilia/part", "helper/ana/hers", "guri/emilia/trip", "terminal"].map((path) => idOf(guri, path));
  const archive = (channel) => [call("POST /channels/:channel/archive", { channel })];
  for (const other of others) {
    provider.at["guri/emilia"] = [archive([mine, other]), "no"];
    write(guri, "cancel them", "guri/emilia");
    await settle(guri);
    expect(lastRead()).toContain(`${other} is not the id of a chat that you opened for emilia`);
  }
  provider.at["helper/emilia/big"] = [[send("terminal", "cancel it")], "ok"];
  provider.at.terminal = [archive(mine), "no"];
  write(guri, "tell them", "helper/emilia/big");
  await settle(guri);
  expect(JSON.stringify(provider.requests)).toContain("only a person can ask for that");
  expect(guri.find("m.content -> '$.archived' IS NOT NULL")).toEqual([]);

  provider.at["guri/emilia"] = [[call("GET /channels", {})], archive(mine), "done"];
  write(guri, "cancel mine", "guri/emilia");
  await settle(guri);
  expect(progressOf(guri, "helper/emilia/mine")).toMatchObject({ state: "archived", step: "by guri" });

  provider.at["guri/emilia/self"] = ["Which one?"];
  await open(guri, [{ name: "self", agent: "guri" }]);
  const self = idOf(guri, "guri/emilia/self");
  provider.at["guri/emilia/self"] = [archive(self), "late"];
  write(guri, "cancel this", self);
  await settle(guri);
  expect(progressOf(guri, "guri/emilia/self").state).toBe("archived");
  expect(texts(guri, "guri/emilia/self")).not.toContain("late");
  close(guri);
});

test("in a channel with more people an agent only finds the chats that it opened there for the one who asks", async () => {
  const guri = create();
  await open(guri, [{ name: "here" }]);
  await open(guri, [{ name: "hidden" }], { channel: "guri/emilia" });
  await settle(guri);
  const found = async (channel, author) => {
    provider.at[channel] = [[call("GET /channels", {})], "ok"];
    write(guri, "@guri what is there?", channel, author);
    await settle(guri);
    return JSON.parse(provider.requests.at(-1).messages.at(-1).content[0].content).channels.filter(({ progress }) => progress).map(({ path }) => path).sort();
  };
  expect(await found("terminal", "emilia")).toEqual(["helper/emilia/here"]);
  expect(await found("terminal", "ana")).toEqual([]);
  expect(await found("guri/emilia", "emilia")).toEqual(["helper/emilia/here", "helper/emilia/hidden"]);
  close(guri);
});

test("a chat that is cancelled takes the open ones that it opened with it, and theirs, and one that is done takes none", async () => {
  const guri = create();
  const chat = (name, more) => chatWith({ agent: "helper", goal: name, text: name, name, ...more });
  const path = (name) => `helper/emilia/${name}`;
  const states = (...names) => names.map((name) => progressOf(guri, path(name)).state);
  const never = new Promise(() => {});
  for (const [top, cancel] of [["a", async (id) => {
    provider.at.terminal = [[call("POST /channels/:channel/archive", { channel: id })], "cancelled"];
    write(guri, "@guri cancel it");
    await rest();
  }], ["b", (id) => guri.call("POST /channels/:channel/archive", { channel: id }, person)]]) {
    const [middle, low, over, later] = ["middle", "low", "over", "later"].map((name) => `${top} ${name}`);
    provider.at = { [path(top)]: [[chat(middle), chat(over)], "on its way"], [path(middle)]: [[chat(low)], "on its way"], [path(low)]: [never], [path(over)]: [[call("chat/done", { result: "R" })], "ok"] };
    await open(guri, [{ name: top }]);
    provider.at[path(top)] = [[chat(later, { waits: [idOf(guri, path(middle))] })], "ok"];
    write(guri, "one more", path(top));
    await rest();
    guri.create(`@helper/${top}/hers`, "emilia", "emilia", "it is hers");
    await rest();
    expect(states(middle, low, over, later)).toEqual(["waiting", "working", "done", "todo"]);
    await cancel(idOf(guri, path(top)));
    await settle(guri);
    expect(states(top, middle, low, over, later, `${top}/hers`)).toEqual(["archived", "archived", "archived", "done", "archived", "needs"]);
    expect(texts(guri, path(later))).toEqual([later]);
    expect(progressOf(guri, path(low)).step).toBe(top === "a" ? "by guri" : "");
  }

  provider.at = { [path("c")]: [[chat("c low"), call("chat/done", {})], "ok"], [path("c low")]: ["Which one?"] };
  await open(guri, [{ name: "c" }]);
  await settle(guri);
  guri.call("POST /channels/:channel/archive", { channel: idOf(guri, path("c")) }, person);
  expect(states("c", "c low")).toEqual(["archived", "needs"]);
  close(guri);
});
