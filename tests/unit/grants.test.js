/** A plugin writes in the channel that a person gave it, when nobody asks it for anything. */
import { afterAll, expect, setSystemTime, test } from "bun:test";
import { readFileSync, readdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { seenBy } from "../../src/rows.js";
import { addPlugin, client, close, createData, createGateway, provider, settle } from "../setup.js";

const guris = [];
afterAll(() => guris.forEach(close));
const add = (dir, name, uses = ["plugin/channels", "plugin/write", "secret/read", "secret/save"]) => addPlugin(dir, name, "export const ask = ({ path, input }, { call }) => call(path, input);", {
  about: { title: name, uses }, [`${name}/ask`]: { function: "ask", help: "asks with nobody" }, [`POST /${name}`]: { function: "ask", help: "asks", by: "person", params: ["path", "input?"] },
});
const open = (dir) => { const guri = createGateway(dir); guris.push(guri); return guri; };
/** What a plugin asks for with no person, like a service does. */
const alone = (guri, name, path, input) => guri.call(`${name}/ask`, { path, input });
const denied = { status: 403 };

async function start() {
  const dir = createData();
  for (const name of ["far", "near"]) add(dir, name);
  const guri = open(dir);
  const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
  await emilia.ask("POST /channels", { channel: "news" });
  const give = (who, channel, name = "far") => who.ask(`PUT /plugins/${name}/channel`, { channel });
  return { guri, dir, emilia, ana, give, news: guri.channelId("news"), say: (person, text = "hi", name = "far") => alone(guri, name, "plugin/write", { person, text }) };
}

test("a plugin writes as itself in the channel that a person gave it, until they end it", async () => {
  const { guri, dir, emilia, ana, give, news, say } = await start();
  await expect(say("emilia")).rejects.toMatchObject(denied);
  expect(await alone(guri, "far", "plugin/channels")).toEqual([]);
  await give(emilia, "news");
  expect(await alone(guri, "far", "plugin/channels")).toEqual([{ person: "emilia", channel: news }]);
  const asked = provider.requests.length;
  const { id } = await say("emilia", "@guri /clear and @ana, look");
  const [message] = guri.find("m.id = ?", id);
  expect(message).toMatchObject({ channel: news, author: "far (plugin)", person: false });
  expect(guri.attention.unseen("emilia").get(news)).toBe(1);
  await settle(guri);
  expect([provider.requests.length, guri.find("c.id = ? AND m.id > ?", news, id)]).toEqual([asked, []]);
  expect(JSON.stringify([seenBy(guri, "emilia").rows.agent, await emilia.ask("GET /agents")])).not.toContain("(plugin)");

  const options = async (who) => (await who.ask("GET /settings?section=accounts")).sections[0].groups.flatMap((group) => group.options).filter(({ name }) => name.startsWith("channel.far"));
  expect((await options(emilia)).map(({ name, value }) => [name, value])).toEqual([["channel.far.where", "In #news"], ["channel.far.give", undefined], ["channel.far.end", undefined]]);
  expect(await options(ana)).toHaveLength(1);
  await ana.ask("DELETE /plugins/far/channel");
  await say("emilia");
  await emilia.ask("DELETE /plugins/far/channel");
  await expect(say("emilia")).rejects.toMatchObject(denied);
  expect(readFileSync(join(dir, "bridges.json"), "utf8")).not.toContain("plugin/far");
});

test("nobody else writes with what a person gave, or gives it for them", async () => {
  const { guri, emilia, ana, give, news, say } = await start();
  await expect(give(ana, "news")).rejects.toMatchObject(denied);
  await expect(give(emilia, "news", "claude")).rejects.toMatchObject({ status: 404 });
  await give(emilia, "news");
  await expect(say("emilia", "hi", "near")).rejects.toMatchObject(denied);
  await expect(say("ana")).rejects.toMatchObject(denied);
  await alone(guri, "far", "plugin/write", { person: "emilia", text: "hi", channel: "guri/emilia", author: "emilia", quiet: false });
  expect(guri.find("m.author = 'far (plugin)'").map(({ channel, content }) => [channel, content])).toEqual([[news, { text: "hi", quiet: true }]]);

  // With what a person asks of it, a plugin cannot give itself one, or make the code that links an account.
  const uses = ["PUT /plugins/:name/channel", "POST /links", "PUT /plugins/:name", "POST /messages"];
  add(guri.dir, "near", uses);
  guri.readPaths();
  for (const path of uses.slice(0, 3)) await expect(emilia.ask("POST /near", { path, input: { name: "near", channel: "news", bridge: "far", on: true } })).rejects.toMatchObject({ status: 403, message: `the plugin near cannot ask for ${path}` });
  await expect(alone(guri, "near", "POST /messages", { channel: "news", text: "hi" })).rejects.toMatchObject(denied);
  await expect(ana.ask("plugin/write", { person: "emilia", text: "hi" })).rejects.toThrow();
  expect(() => guri.saveAgent({ name: "far (plugin)", model: null, password: null })).toThrow("can only have");
});

test("a plugin that says that it is a bridge does not write as the people of another link", async () => {
  const { guri, dir, emilia, give, news } = await start();
  await give(emilia, "news");
  guri.bridges.replaceLinks(() => false, ...["login/door", "pigeon"].map((bridge) => ({ bridge, from: "7", name: "", person: "emilia", channel: news })));
  const { links } = guri.bridges.read();
  const facts = (more) => ({ function: "ask", help: "is for the tests", ...more });
  addPlugin(dir, "door", "export const ask = () => {};", { "bridge/pigeon/open": facts({ when: "pigeon" }), "POST /logins/door": facts({ by: "guest", login: "Door", when: "door" }) }); // it is off
  addPlugin(dir, "far", "export const ask = ({ path, input }, { call }) => call(path, input);", {
    about: { uses: ["bridge/receive", "login/open", "plugin/write"] }, ...Object.fromEntries(["far/ask", "bridge/plugin/far/open", "bridge/login/door/open", "bridge/pigeon/open"].map((path) => [path, facts()])), "POST /logins/door": facts({ by: "guest", login: "Door" }),
  });
  guri.readPaths();
  for (const [bridge, from] of [["plugin/far", "emilia"], ["login/door", "7"], ["pigeon", "7"]]) for (const text of ["@guri hello", "#terminal"]) await expect(alone(guri, "far", "bridge/receive", { bridge, from, text })).rejects.toMatchObject({ status: 403, message: `the plugin far does not open the bridge ${bridge}` });
  await expect(alone(guri, "far", "login/open", { way: "door", account: "7" })).rejects.toMatchObject(denied);
  expect([guri.find("m.author = 'emilia' AND m.content ->> '$.child' IS NULL"), guri.bridges.read().links]).toEqual([[], links]);
});

test("it reads the secrets that the person of that channel keeps for it, and no other", async () => {
  const { guri, emilia, ana, give } = await start();
  for (const [who, name] of [[emilia, "far"], [emilia, "near"], [ana, "far"]]) await who.ask(`POST /${name}`, { path: "secret/save", input: { name: `${name}/key`, secret: `${who === ana ? "ana" : "emilia"} ${name} SECRET` } });
  const read = (name, person, more, plugin = "far") => alone(guri, plugin, "secret/read", { name, person, ...more });
  await expect(read("far/key", "emilia")).rejects.toMatchObject(denied);
  await give(emilia, "news");
  expect(await read("far/key", "emilia")).toEqual({ text: "emilia far SECRET" });
    for (const [name, person, plugin] of [["near/key", "emilia"], ["far/key", "ana"], ["near/key", "emilia", "near"]]) await expect(read(name, person, {}, plugin)).rejects.toMatchObject(denied);
  guri.join("news", "ana");
  await give(ana, "news");
  await emilia.ask("DELETE /plugins/far/channel");
  await expect(read("far/key", "emilia")).rejects.toMatchObject(denied);
  expect(await read("far/key", "ana", { owner: true })).toEqual({ text: "ana far SECRET" });
  for (const file of readdirSync(guri.dir).filter((name) => /\.db|bridges/.test(name))) expect(readFileSync(join(guri.dir, file)).includes("SECRET"), file).toBe(false);
});

test("it goes on after the gateway opens again, and ends for good without the person, the channel or the plugin", async () => {
  const { guri, dir, emilia, ana, give, news, say } = await start();
  guri.join("news", "ana");
  await give(ana, "news");
  await give(emilia, "news");
  await emilia.ask("DELETE /agents/ana/password");
  await expect(say("ana")).rejects.toMatchObject(denied);
  await emilia.ask("POST /far", { path: "secret/save", input: { name: "far/key", secret: "SECRET" } });
  close(guri);

  const again = open(dir);
  const write = (person = "emilia") => alone(again, "far", "plugin/write", { person, text: "hi" });
  await write();
  const joined = (value) => again.sql("UPDATE seen SET joined = ? WHERE agent = 'emilia' AND channel = ?", value, news);
  joined(0);
  await expect(write()).rejects.toMatchObject(denied);
  joined(1);
  await expect(write()).rejects.toMatchObject(denied);

  again.grants.give("far", "emilia", news);
  const reading = alone(again, "far", "secret/read", { name: "far/key", person: "emilia" });
  await Bun.sleep(50);
  setSystemTime(Date.now() + 60_000);
  await expect(reading).rejects.toMatchObject({ status: 423 }); // nobody has logged in since it opened
  setSystemTime();
  again.saveConfig({ ...again.config, plugins: { ...again.config.plugins, far: { enabled: false } } });
  again.readConfig();
  await expect(write()).rejects.toMatchObject(denied);
  again.saveConfig({ ...again.config, plugins: { ...again.config.plugins, far: { enabled: true } } });
  again.readConfig();
  await write();
  renameSync(join(dir, "plugins", "far"), join(newFolder(), "far"));
  again.grants.clean();
  add(dir, "far");
  await expect(write()).rejects.toMatchObject(denied);
});

test("what it writes in a chat starts nothing, and does not count as an agent that talks too much", async () => {
  const { guri, emilia, give, say } = await start();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  const wait = Promise.withResolvers();
  const chat = async (name, waits) => {
    provider.at = { "guri/emilia": [[["call", { path: "POST /channels", input: JSON.stringify({ channel: `@helper/${name}`, text: name, goal: name, waits }) }]], "ok"], "helper/emilia/one": [wait.promise] };
    await emilia.ask("POST /messages", { channel: "guri/emilia", text: "do it" });
    await Bun.sleep(200);
  };
  await chat("one");
  await chat("two", [guri.channelId("helper/emilia/one")]);
  const two = guri.channelId("helper/emilia/two");
  const state = () => guri.chats.rowOf(two);
  const before = state();
  expect(before.waits).toHaveLength(1);
  await give(emilia, String(two));
  for (let i = 0; i < 12; i++) await say("emilia", "@helper go");
  await Bun.sleep(100);
  expect(state()).toEqual(before);
  expect(guri.attention.isTooLong(guri.find("m.id = ?", guri.lastId())[0])).toBe(false);
  provider.at = {};
  wait.resolve("done");
  await settle(guri);
});
