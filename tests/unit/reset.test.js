import { Database } from "bun:sqlite";
import { expect, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { serve } from "../../src/server.js";
import { PASSWORD, client, close, createData, createGateway, newPort, openGuri, provider, until } from "../setup.js";

const read = (dir, file) => JSON.parse(readFileSync(join(dir, file), "utf8"));

/** A gateway that a test can start from zero, and open again as the process that watches does. */
function open() {
  const dir = createData();
  const gateway = { guri: createGateway(dir, newPort()), restarts: 0 };
  const watch = () => { gateway.guri.restart = () => gateway.restarts++; };
  gateway.reopen = (key) => {
    gateway.guri.close();
    close(gateway.guri);
    gateway.guri = openGuri(dir, key);
    gateway.guri.close = serve(gateway.guri);
    watch();
  };
  watch();
  return gateway;
}

test("only the owner, and only writing their name", async () => {
  const { guri } = await open();
  const emilia = await client(guri).login("emilia");
  const ana = await client(guri).login("ana");
  await emilia.ask("POST /messages", { channel: guri.channelId("terminal"), text: "hello" });
  await expect(ana.ask("POST /reset", { name: "emilia" })).rejects.toThrow("only the owner");
  await expect(emilia.ask("POST /reset", { name: "Emilia" })).rejects.toThrow("nothing changed");
  expect(guri.find("m.content ->> '$.text' = 'hello'")).toHaveLength(1);
  expect(guri.stopped).toBe(false);
  expect(existsSync(join(guri.dir, "before-reset"))).toBe(false);
  guri.close();
  close(guri);
});

test.each([["in clear"], ["encrypted"]])("what goes and what stays, %s", async (kind) => {
  const gateway = await open();
  let { guri } = gateway;
  const emilia = await client(guri).login("emilia");
  const other = await client(guri).login("emilia");
  const ana = await client(guri).login("ana");
  await emilia.ask("POST /invites", { name: "bob" });
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  const terminal = guri.channelId("terminal");
  for (const name of ["guri", "helper"]) await emilia.ask(`PATCH /agents/${name}/config`, { effort: "high" });
  await emilia.ask("POST /messages", { channel: terminal, text: "something private" });
  await emilia.ask("PUT /keys", { name: "main", keys: "ctrl" });
  mkdirSync(join(guri.dir, "workspace"), { recursive: true });
  writeFileSync(join(guri.dir, "workspace", "notes.txt"), "of an agent");
  mkdirSync(guri.images, { recursive: true });
  writeFileSync(join(guri.images, "0123456789abcdef.webp"), "the picture of the owner");
  guri.sql("UPDATE agents SET picture = '0123456789abcdef.webp' WHERE name = 'emilia'");
  writeFileSync(join(guri.dir, "board.json"), JSON.stringify({ emilia: { sort: "hand", hand: [1] }, ana: { sort: "name" } }));
  writeFileSync(join(guri.dir, "wiki.json"), JSON.stringify({ emilia: { mode: "source", opened: [1] }, ana: { mode: "preview" } }));
  guri.saveConfig(guri.config = { ...guri.config, plugins: { boat: {} } });
  guri.readPaths();
  writeFileSync(join(guri.dir, "boat.json"), JSON.stringify({ guri: "before", machines: { "guri/1/emilia": { id: "box" } }, starts: [] }));
  writeFileSync(join(guri.dir, "mcp.json"), JSON.stringify([{ person: "emilia", name: "mine", url: "http://x" }, { person: "ana", name: "hers", url: "http://y" }]));
  writeFileSync(join(guri.dir, "bridges.json"), JSON.stringify({ sent: { fake: 99 }, links: [{ bridge: "fake", from: "1", person: "emilia", channel: terminal }, { bridge: "fake", from: "2", person: "ana", channel: terminal }] }));
  let key;
  if (kind === "encrypted") {
    guri.keepKey = async (kept) => Boolean(key = kept);
    const { copy } = await emilia.ask("POST /encryption", { password: PASSWORD });
    await emilia.ask("PUT /encryption", { code: copy });
  }
  const before = guri.lastId();
  const owner = guri.agent("emilia");

  await guri.call("agent/machines/refresh");
  await until(() => guri.machines.length, "the machine is listed");
  expect(JSON.stringify(await emilia.ask("GET /settings?section=advanced"))).toContain("1 in Boat");

  // A turn that is running.
  provider.at.terminal = [new Promise(() => {})];
  await emilia.ask("POST /messages", { channel: terminal, text: "@guri go", host: "near" });
  await until(() => guri.turns.size);

  const { text } = await emilia.ask("POST /reset", { name: "emilia" });
  const copy = join(guri.dir, "before-reset");
  expect(text).toContain(copy);
  expect(text).toContain("1 in Boat");
  expect(text).not.toContain("A plugin kept");
  await until(() => gateway.restarts === 1);
  gateway.reopen(key);
  guri = gateway.guri;

  expect(guri.agents().map(({ name }) => name).sort()).toEqual(["claude", "emilia", "guri"].filter((name) => guri.agent(name)).sort());
  for (const gone of ["ana", "bob", "helper"]) expect(guri.agent(gone)).toBeUndefined();
  expect(guri.channels()).toEqual(["guri/emilia"]);
  expect(guri.channelId("guri/emilia")).toBeGreaterThan(terminal);
  expect(guri.find("TRUE").map(({ id, content }) => [id > before, content.text.includes(copy)])).toEqual([[true, true]]);
  expect(guri.sql("SELECT * FROM invites")).toEqual([]);
  expect(guri.sql("SELECT DISTINCT agent FROM sessions")).toEqual([{ agent: "emilia" }]);
  expect(guri.agent("emilia")).toMatchObject({ password: owner.password, salt: owner.salt, subscriptions: owner.subscriptions });
  expect(guri.config.shortcuts.people.emilia).toEqual({ main: "ctrl" });
  expect(guri.config.agents).toEqual({ guri: { effort: "high" } });
  const bots = guri.setting("bots", "/");
  expect(bots).toEqual([...new Set(bots)]);
  expect(bots).not.toContain("helper");
  expect(existsSync(join(guri.dir, "workspace", "notes.txt"))).toBe(false);
  expect(readFileSync(join(copy, "workspace", "notes.txt"), "utf8")).toBe("of an agent");
  expect(existsSync(join(copy, "chat.db"))).toBe(true);
  expect(read(copy, "mcp.json").map(({ name }) => name)).toEqual(["mine", "hers"]);
  expect(readFileSync(join(guri.images, "0123456789abcdef.webp"), "utf8")).toBe("the picture of the owner");
  expect(read(guri.dir, "board.json")).toEqual({ emilia: { sort: "hand" } });
  expect(read(guri.dir, "wiki.json")).toEqual({ emilia: { mode: "source" } });
  expect(read(guri.dir, "boat.json")).toMatchObject({ machines: {}, starts: [] });
  expect(read(guri.dir, "boat.json").guri).not.toBe("before");
  expect(read(guri.dir, "mcp.json").map(({ name }) => name)).toEqual(["mine"]);
  expect(read(guri.dir, "bridges.json")).toEqual({ sent: {}, links: [{ bridge: "fake", from: "1", person: "emilia", channel: guri.channelId("guri/emilia") }] });

  expect(await client(guri, emilia.token).status("GET /channels")).toBe(200);
  expect(await client(guri, other.token).status("GET /channels")).toBe(200);
  expect(await client(guri, ana.token).status("GET /channels")).toBe(401);

  // It works as a new one.
  const again = client(guri, emilia.token);
  const chat = guri.channelId("guri/emilia");
  provider.answers = ["hi again"];
  await again.ask("POST /messages", { channel: chat, text: "hello again", host: "near" });
  await until(() => guri.find("m.content ->> '$.text' IS NOT NULL").length === 3);
  expect((await again.ask(`GET /messages?channel=${chat}`)).map((message) => message.content.text).slice(1)).toEqual(["hello again", "hi again"]);
  guri.close();
  close(guri);
});

test("what a plugin that is off kept goes too, and what waited is in the copy", async () => {
  const gateway = open();
  const { guri } = gateway;
  const emilia = await client(guri).login("emilia");
  guri.saveConfig(guri.config = { ...guri.config, plugins: { mcp: { enabled: false } } });
  guri.readPaths();
  writeFileSync(join(guri.dir, "mcp.json"), JSON.stringify([{ person: "emilia", name: "mine", url: "http://x" }, { person: "ana", name: "hers", url: "http://y" }]));
  mkdirSync(join(guri.dir, "machine", "one"), { recursive: true });
  const held = (folder) => {
    const db = new Database(join(folder, "whatsapp.db"));
    try { return db.query("SELECT text FROM held").all(); } finally { db.close(); }
  };
  const db = new Database(join(guri.dir, "whatsapp.db"), { create: true });
  db.exec("CREATE TABLE messages (id TEXT PRIMARY KEY, person TEXT NOT NULL, at INTEGER NOT NULL, event TEXT); CREATE TABLE held (id INTEGER PRIMARY KEY, person TEXT NOT NULL, text TEXT NOT NULL); INSERT INTO held (person, text) VALUES ('1', 'late')");
  db.close();

  const { text } = await emilia.ask("POST /reset", { name: "emilia" });
  expect(text).not.toContain("A plugin kept");
  const copy = join(guri.dir, "before-reset");
  expect(read(guri.dir, "mcp.json").map(({ name }) => name)).toEqual(["mine"]);
  expect([existsSync(join(guri.dir, "machine")), existsSync(join(copy, "machine", "one"))]).toEqual([false, true]);
  expect(held(guri.dir)).toEqual([]);
  expect(held(copy)).toEqual([{ text: "late" }]);
  expect(statSync(copy).mode & 0o777).toBe(0o700);
  await until(() => gateway.restarts === 1);
  guri.close();
  close(guri);
});

test("a failure in the middle leaves everything", async () => {
  const gateway = await open();
  const { guri } = gateway;
  const emilia = await client(guri).login("emilia");
  await emilia.ask("POST /messages", { channel: guri.channelId("terminal"), text: "hello" });
  guri.saveConfig(guri.config = { ...guri.config, channels: { terminal: { private: true } } });
  const config = readFileSync(join(guri.dir, "config.json"), "utf8");
  writeFileSync(join(guri.dir, "bridges.json"), "not JSON");
  mkdirSync(join(guri.dir, "workspace"), { recursive: true });
  writeFileSync(join(guri.dir, "workspace", "notes.txt"), "of an agent");
  await expect(emilia.ask("POST /reset", { name: "emilia" })).rejects.toThrow();
  await until(() => gateway.restarts === 1);
  expect(guri.find("m.content ->> '$.text' = 'hello'")).toHaveLength(1);
  expect(guri.agent("ana")).toBeDefined();
  expect(guri.channels()).toContain("terminal");
  expect(readFileSync(join(guri.dir, "config.json"), "utf8")).toBe(config);
  expect(readFileSync(join(guri.dir, "workspace", "notes.txt"), "utf8")).toBe("of an agent");
  expect(existsSync(join(guri.dir, "before-reset"))).toBe(false);
  guri.close();
  close(guri);
});

test("a plugin that never answers does not leave guri closed", async () => {
  const gateway = open();
  const { guri } = gateway;
  const emilia = await client(guri).login("emilia");
  guri.paths.set("echo/reset", { run: () => new Promise(() => {}) });
  const { sleep } = Bun;
  const limit = spyOn(Bun, "sleep").mockImplementation((ms) => sleep(ms === 30_000 ? 200 : ms));
  try {
    expect((await emilia.ask("POST /reset", { name: "emilia" })).text).toContain("A plugin kept what it had: echo/reset: it did not answer");
    await until(() => gateway.restarts === 1);
  } finally { limit.mockRestore(); }
  guri.close();
  close(guri);
});
