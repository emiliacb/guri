/** A person changes their user name: all that is theirs follows it, all or nothing, and who takes the old one gets nothing. */
import { expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { computerKey, computerOf } from "../../src/hosts.js";
import { serve } from "../../src/server.js";
import { PASSWORD, client, close, createData, createGateway, openGuri, settle, until } from "../setup.js";

setDefaultTimeout(30_000);
const read = (guri, file) => JSON.parse(readFileSync(join(guri.dir, file), "utf8"));
const THEIRS = "another password of theirs";
const keep = (guri, file, value) => writeFileSync(join(guri.dir, file), JSON.stringify(value));
const textsOf = (guri, path) => guri.find("c.path = ? AND m.content ->> '$.text' <> ''", path).map(({ author, content }) => [author, content.text]);

/** A gateway that opens again as the process that watches does. */
function open() {
  const dir = createData();
  const gateway = { guri: createGateway(dir), restarts: 0, key: undefined };
  const watch = () => {
    gateway.guri.restart = () => gateway.restarts++;
    gateway.guri.keepKey = async (kept) => Boolean(gateway.key = kept);
  };
  gateway.reopen = () => {
    gateway.guri.close();
    close(gateway.guri);
    gateway.guri = openGuri(dir, gateway.key);
    gateway.guri.close = serve(gateway.guri);
    watch();
    return gateway.guri;
  };
  gateway.rename = async (who, name) => {
    const before = gateway.restarts;
    const answer = await who.ask("PUT /username", { name });
    await until(() => gateway.restarts > before, "it asks to open again");
    gateway.reopen();
    return answer;
  };
  gateway.end = () => { gateway.guri.close(); close(gateway.guri); };
  watch();
  return gateway;
}
/** Somebody new, with an invitation. */
async function come(guri, owner, name) {
  const { code } = await owner.ask("POST /invites", { name });
  await client(guri).ask(`PUT /agents/${name}/password`, { password: THEIRS, code });
  return client(guri).login(name, THEIRS);
}

test.each([["in clear"], ["encrypted"]])("all that is theirs follows it, and the next one with the old name gets nothing, %s", async (kind) => {
  const gateway = open();
  let { guri } = gateway;
  const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
  const terminal = guri.channelId("terminal");
  await emilia.ask("PUT /agents/ana/role", { role: "admin" });
  const said = guri.send("@ana look at this, with @anabel", { channel: terminal, author: "emilia" });
  guri.send("I did", { channel: terminal, author: "ana" });
  guri.send("only for us", { channel: "@ana", author: "emilia" });
  guri.send("only for guri", { channel: guri.channelId("ana/guri/trip"), author: "ana" });
  await settle(guri);
  await ana.ask("PUT /keys", { name: "main", keys: "ctrl" });
  guri.call("PATCH /channels/:channel", { channel: terminal, goal: "sell ten" }, { person: "ana" });
  guri.saveConfig(guri.config = { ...guri.config, talks: { ana: { "task-finder": "off" } }, channels: { ...guri.config.channels, "ana/guri/trip": { effort: "high" } } });
  keep(guri, "bridges.json", { sent: {}, links: [{ bridge: "login/fake", from: "7", person: "ana" }] });
  keep(guri, "board.json", { ana: { sort: "name" } });
  if (kind === "encrypted") {
    const { copy } = await emilia.ask("POST /encryption", { password: PASSWORD });
    await emilia.ask("PUT /encryption", { code: copy });
  }
  const role = guri.people.roleOf("ana");
  const before = textsOf(guri, "ana/guri/trip");

  expect((await gateway.rename(ana, "@Bea")).text).toContain("guri opens again");
  ({ guri } = gateway);
  expect([guri.agent("ana"), guri.agent("bea")?.name, existsSync(join(guri.dir, "renaming.json"))]).toEqual([undefined, "bea", false]);
  expect(await ana.status("GET /channels")).toBe(200); // the session of before
  expect(textsOf(guri, "terminal").slice(0, 2)).toEqual([["emilia", "@bea look at this, with @anabel"], ["bea", "I did"]]);
  expect(textsOf(guri, "bea/emilia")).toEqual([["emilia", "only for us"]]);
  expect(textsOf(guri, "bea/guri/trip")).toEqual(before.map(([author, text]) => [author === "ana" ? "bea" : author, text]));
  expect(guri.channels().some((path) => path.split("/").includes("ana"))).toBe(false);
  expect(guri.people.roleOf("bea")).toBe(role);
  expect(guri.config).toMatchObject({ talks: { bea: { "task-finder": "off" } }, shortcuts: { people: { bea: { main: "ctrl" } } }, channels: { "bea/guri/trip": { effort: "high" } } });
  expect(JSON.stringify(read(guri, "config.json"))).not.toMatch(/"ana[/"]/);
  expect(read(guri, "bridges.json").links).toMatchObject([{ person: "bea" }]);
  expect((await emilia.ask(`GET /channels/${terminal}/log`)).map(({ by }) => by)).toContain("bea");
  await ana.ask("PUT /board/filters", { sort: "name" });
  expect(Object.keys(read(guri, "board.json"))).toEqual(["ana"]); // by who they are, and not by their name

  // A change of something around what is said leaves the text as it was written.
  guri.alter(said.id, { marked: true });
  expect(JSON.stringify(guri.savedOf(guri.sql("SELECT m.id, m.channel, c.path, m.author, a.id AS writer, json(m.content) AS content, json(m.log) AS log, m.at FROM messages m JOIN channels c ON c.id = m.channel JOIN agents a ON a.name = m.author WHERE m.id = ?", said.id)[0]))).toContain("@ana look");

  const next = await come(guri, emilia, "ana");
  expect(guri.holderOf("ana")).not.toBe(guri.holderOf("bea"));
  expect([guri.holderOf("bea"), guri.heldBy("ana")]).toEqual(["ana", "bea"]);
  expect(guri.people.roleOf("ana")).toBe("member");
  expect(await next.status(`GET /messages?channel=${guri.channelId("bea/guri/trip")}`)).toBeGreaterThanOrEqual(400);
  expect(textsOf(guri, "ana/guri").concat(textsOf(guri, "ana/emilia")).map(([author]) => author)).not.toContain("bea");
  await next.ask("PUT /board/filters", { sort: "name" });
  expect(Object.keys(read(guri, "board.json")).sort()).toEqual(["ana", guri.holderOf("ana")].sort());
  expect([guri.config.talks.ana, guri.config.shortcuts.people.ana]).toEqual([undefined, undefined]);
  gateway.end();
});

test("a name of before means who had it when it was written", async () => {
  const gateway = open();
  const emilia = await client(gateway.guri).login("emilia");
  const first = await client(gateway.guri).login("ana");
  const channel = gateway.guri.channelId("terminal");
  const write = async (text) => {
    gateway.guri.send(text, { channel, author: "emilia" });
    await Bun.sleep(2);
  };
  await write("one for @ana");
  await gateway.rename(first, "bea");
  await Bun.sleep(2);
  const second = await come(gateway.guri, emilia, "ana");
  await write("two for @ana, and @Bea");
  await gateway.rename(second, "cat");
  await write("three for @ana");
  gateway.guri.amend(gateway.guri.find("m.content ->> '$.text' LIKE 'one%'")[0], "emilia", { text: "one for @bea" }); // the same
  const { id } = gateway.guri.find("m.content ->> '$.text' LIKE 'three%'")[0];
  expect(gateway.guri.logOf("messages", id)).toEqual([]);
  expect(textsOf(gateway.guri, "terminal").map(([, text]) => text)).toEqual(["one for @bea", "two for @cat, and @Bea", "three for @ana"]);
  await gateway.rename(first, "ana"); // and back
  expect(textsOf(gateway.guri, "terminal").map(([, text]) => text)).toEqual(["one for @ana", "two for @cat, and @ana", "three for @ana"]);
  expect([gateway.guri.holderOf("ana"), gateway.guri.heldBy("ana")]).toEqual(["ana", "ana"]);
  gateway.end();
});

test.each([["in clear"], ["encrypted"]])("goals, descriptions and profiles follow it too, with what they had before, %s", async (kind) => {
  const gateway = open();
  const [emilia, ana] = [await client(gateway.guri).login("emilia"), await client(gateway.guri).login("ana")];
  const made = (name) => gateway.guri.create(name, "emilia", "emilia", "@ana sells ten");
  const rowOf = (id) => gateway.guri.channelRows().find((row) => row.id === id);
  const [kept, changed] = [made("kept"), made("changed")];
  gateway.guri.editRow("channels", changed, { goal: "@ana sells two", description: "ask @ana" }, "emilia");
  gateway.guri.editRow("agents", "emilia", { profile: "works with @ana" }, "emilia");
  if (kind === "encrypted") {
    const { copy } = await emilia.ask("POST /encryption", { password: PASSWORD });
    await emilia.ask("PUT /encryption", { code: copy });
  }
  await gateway.rename(ana, "bea");
  await Bun.sleep(2);
  await come(gateway.guri, emilia, "ana");
  const later = made("later");
  expect([rowOf(kept).goal, rowOf(later).goal]).toEqual(["@bea sells ten", "@ana sells ten"]);
  expect(rowOf(changed)).toMatchObject({ goal: "@bea sells two", description: "ask @bea" });
  expect(gateway.guri.agent("emilia").profile).toBe("works with @bea");

  // The same text again is not a change, and another one keeps the one of before.
  const before = gateway.guri.logOf("channels", changed).length;
  gateway.guri.editRow("channels", changed, { goal: "@bea sells two" }, "emilia");
  expect(gateway.guri.logOf("channels", changed)).toHaveLength(before);
  gateway.guri.editRow("channels", changed, { goal: "@ana sells three" }, "emilia");
  gateway.guri.editRow("agents", "emilia", { profile: "works with @ana" }, "emilia");
  expect(rowOf(changed).goal).toBe("@ana sells three");
  expect(gateway.guri.logOf("channels", changed).flatMap(({ was }) => was.goal ?? [])).toEqual(["@bea sells ten", "@bea sells two"]);
  expect(gateway.guri.agent("emilia").profile).toBe("works with @ana");
  expect(gateway.guri.logOf("agents", "emilia").at(-1).was.profile).toBe("works with @bea");
  gateway.end();
});

test("a name that is also the one of a private channel changes nothing of it, and what was left of who had it is of nobody", async () => {
  const gateway = open();
  const ana = await client(gateway.guri).login("ana");
  for (const path of ["sales", "sales/secret", "kept"]) gateway.guri.create(path, "emilia");
  gateway.guri.saveConfig(gateway.guri.config = { ...gateway.guri.config, colors: { ana: { start: "#8c523a", end: "#8d6038", accent: "#ee8355" } }, roles: { secret: "admin" }, channels: { "sales/secret": { private: true }, "secret/guri": { effort: "high" }, kept: { private: true, only: "secret" } } });
  await gateway.rename(ana, "secret");
  const { channels, colors, roles } = read(gateway.guri, "config.json");
  expect(channels).toEqual({ "sales/secret": { private: true }, kept: { private: true } });
  expect(colors).toEqual({ secret: { start: "#8c523a", end: "#8d6038", accent: "#ee8355" } });
  expect(roles?.secret).toBeUndefined();
  gateway.end();
});

test("an offer of before is answered by who it was for", async () => {
  const gateway = open();
  const [emilia, ana] = [await client(gateway.guri).login("emilia"), await client(gateway.guri).login("ana")];
  const { id } = gateway.guri.dispatch({ channel: gateway.guri.enter("@ana", "emilia"), author: "emilia", content: { text: "can you send it", offer: { to: "ana", at: Date.now(), goal: "@ana sends it", offered: "guri" } } });
  await gateway.rename(ana, "bea");
  await come(gateway.guri, emilia, "ana");
  const { offer } = gateway.guri.find("m.id = ?", id)[0].content;
  expect(offer).toMatchObject({ to: "bea", goal: "@bea sends it" });
  await ana.ask(`PUT /messages/${id}/offer`, { accept: true, to: offer.to, goal: offer.goal });
  expect(gateway.guri.find("m.id = ?", id)[0].content.offer.answer).toMatchObject({ by: "bea", accepted: true });
  gateway.end();
});

test("a name that is taken or that is not one, changes nothing", async () => {
  const gateway = open();
  const ana = await client(gateway.guri).login("ana");
  for (const [name, says] of [["emilia", "already somebody"], ["guri", "already somebody"], ["Terminal", "already a channel"], ["two words", "can only have"], ["system", "choose another"], ["ANA", "already"]]) {
    await expect(ana.ask("PUT /username", { name })).rejects.toThrow(says);
  }
  gateway.end();
});

test("when a file cannot be written nothing changes, and the person is told", async () => {
  const gateway = open();
  const ana = await client(gateway.guri).login("ana");
  gateway.guri.send("@ana hello", { channel: gateway.guri.channelId("terminal"), author: "emilia" });
  gateway.guri.saveConfig(gateway.guri.config = { ...gateway.guri.config, talks: { ana: { "task-finder": "off" } } });
  keep(gateway.guri, "bridges.json", { sent: {}, links: [{ bridge: "login/fake", from: "7", person: "ana" }] });
  mkdirSync(join(gateway.guri.dir, "bridges.json.new")); // where it is written first
  const config = readFileSync(join(gateway.guri.dir, "config.json"), "utf8");
  await gateway.rename(ana, "bea");
  const { guri } = gateway;
  expect([guri.agent("bea"), guri.agent("ana")?.name]).toEqual([undefined, "ana"]);
  expect(JSON.parse(config).talks).toEqual(read(guri, "config.json").talks);
  expect(read(guri, "bridges.json").links[0].person).toBe("ana");
  expect(textsOf(guri, "terminal")).toEqual([["emilia", "@ana hello"]]);
  expect(guri.find("c.path IN ('ana/guri', 'guri/ana')").map(({ content }) => JSON.stringify(content)).join()).toContain("nothing changed");
  expect(existsSync(join(guri.dir, "renaming.json"))).toBe(false);
  expect(await ana.status("GET /channels")).toBe(200);
  gateway.end();
});

test.each([["before the database"], ["after it"]])("cut in the middle, %s, it is finished when guri opens", async (kind) => {
  const gateway = open();
  const ana = await client(gateway.guri).login("ana");
  gateway.guri.saveConfig(gateway.guri.config = { ...gateway.guri.config, talks: { ana: { "task-finder": "off" } } });
  const text = readFileSync(join(gateway.guri.dir, "config.json"), "utf8");
  const order = { from: "ana", to: "bea", files: [{ name: "config.json", text }] };
  if (kind === "after it") await gateway.rename(ana, "bea");
  else writeFileSync(join(gateway.guri.dir, "config.json"), text.replace('"ana"', '"bea"')); // it was written, and the database was not
  keep(gateway.guri, "renaming.json", order);
  const guri = gateway.reopen();
  expect([guri.agent("ana"), guri.agent("bea")?.name]).toEqual([undefined, "bea"]);
  expect(read(guri, "config.json").talks).toEqual({ bea: { "task-finder": "off" } });
  expect(guri.calledNow("ana", 0)).toBe("bea");
  expect(guri.sql("SELECT json_array_length(log) AS many FROM agents WHERE name = 'bea'")[0].many).toBe(1);
  expect(existsSync(join(guri.dir, "renaming.json"))).toBe(false);
  gateway.end();
});

test("when the database has the name already and a file cannot be written, guri does not open and says which one", async () => {
  const gateway = open();
  const ana = await client(gateway.guri).login("ana");
  const { dir } = gateway.guri;
  gateway.guri.saveConfig(gateway.guri.config = { ...gateway.guri.config, roles: { ...gateway.guri.config.roles, ana: "admin" }, talks: { ana: { "task-finder": "off" } } });
  keep(gateway.guri, "bridges.json", { sent: {}, links: [{ bridge: "login/fake", from: "7", person: "ana" }] });
  const files = ["config.json", "bridges.json"].map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }));
  await gateway.rename(ana, "bea");
  for (const { name, text } of files) writeFileSync(join(dir, name), text);
  keep(gateway.guri, "renaming.json", { from: "ana", to: "bea", files });
  mkdirSync(join(dir, "bridges.json.new")); // where it is written first
  expect(() => gateway.reopen()).toThrow(join(dir, "bridges.json could not be written"));
  expect(existsSync(join(dir, "renaming.json"))).toBe(true);

  rmdirSync(join(dir, "bridges.json.new"));
  gateway.guri.close = () => {};
  const guri = gateway.reopen();
  expect([guri.agent("ana"), guri.agent("bea")?.name, guri.people.roleOf("bea")]).toEqual([undefined, "bea", "admin"]);
  expect(read(guri, "config.json").talks).toEqual({ bea: { "task-finder": "off" } });
  expect(read(guri, "bridges.json").links[0].person).toBe("bea");
  expect(existsSync(join(dir, "renaming.json"))).toBe(false);
  gateway.end();
});

test("a page that is saved again still names who it named, also when somebody else had that name when it was written", async () => {
  const gateway = open();
  const emilia = await client(gateway.guri).login("emilia");
  const ana = await client(gateway.guri).login("ana");
  const bea = await come(gateway.guri, emilia, "bea");
  const { join: channel } = await emilia.ask("POST /wiki/pages", { name: "food" });
  const bodyOf = async () => (await emilia.ask(`GET /wiki?channel=${channel}`)).page.body;
  const save = async (text) => emilia.ask("PATCH /wiki/pages", { channel, text, from: (await bodyOf()).from });
  await save("ask @ana");
  await gateway.rename(bea, "cris");
  await gateway.rename(ana, "bea");
  expect((await bodyOf()).text).toBe("ask @bea");
  await save("ask @bea");
  expect((await bodyOf()).text).toBe("ask @bea");
  gateway.end();
});

test("the owner with another name still starts guri from zero, and keeps what plugins have of them", async () => {
  const gateway = open();
  const emilia = await client(gateway.guri).login("emilia");
  keep(gateway.guri, "board.json", { emilia: { sort: "hand" }, ana: { sort: "name" } });
  await gateway.rename(emilia, "mila");
  expect(gateway.guri.owner()).toBe("mila");
  const before = gateway.restarts;
  await emilia.ask("POST /reset", { name: "mila" });
  await until(() => gateway.restarts > before);
  gateway.reopen();
  expect(gateway.guri.agent("mila")?.name).toBe("mila");
  expect(gateway.guri.holderOf("mila")).toBe("emilia");
  expect(Object.keys(read(gateway.guri, "board.json"))).toEqual(["emilia"]);
  gateway.end();
});

test("a computer stays of its person", async () => {
  const gateway = open();
  const ana = await client(gateway.guri).login("ana");
  const key = (guri, person) => computerKey({ bot: "guri", channel: 1, person, holder: guri.holderOf(person) });
  const before = key(gateway.guri, "ana");
  await gateway.rename(ana, "bea");
  expect(key(gateway.guri, "bea")).toBe(before);
  expect(gateway.guri.hosts.withPerson(computerOf(before))).toMatchObject({ person: "bea", holder: "ana" });
  gateway.end();
});
