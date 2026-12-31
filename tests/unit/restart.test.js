/** The owner opens the gateway again: what was going on goes on after, and one that could not open does not close. */
import { afterEach, expect, spyOn, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tryOut } from "../../src/gateway.js";
import { NEVER } from "../../src/programs.js";
import { PASSWORD, addPlugin, client, close, createGateway, openGuri, provider, until } from "../setup.js";

let guri;
let restarts;
function open() {
  guri = createGateway();
  restarts = 0;
  guri.restart = () => restarts++;
  return client(guri).login("emilia");
}
afterEach(() => {
  guri.close?.();
  close(guri);
});
const texts = () => guri.find("c.path = 'terminal' AND m.content ->> '$.text' IS NOT NULL").map(({ content }) => content.text);
const optionsOf = async (who) => (await who.ask("GET /settings?section=advanced")).sections.flatMap(({ groups }) => groups).flatMap(({ options }) => options.map(({ name }) => name));

test("only the owner has it, and no plugin", async () => {
  const emilia = await open();
  const ana = await client(guri).login("ana");
  guri.saveConfig(guri.config = { ...guri.config, roles: { ...guri.config.roles, ana: "admin" } });
  expect(await optionsOf(emilia)).toContain("restart");
  expect(await optionsOf(ana)).toContain("server.name");
  expect(await optionsOf(ana)).not.toContain("restart");
  expect(await ana.status("POST /restart", {})).toBe(403);
  expect(NEVER.test("POST /restart")).toBe(true);
  expect(guri.stopped).toBe(false);
});

test("a step on its way ends before, and its turn goes on in the next gateway without doing it twice", async () => {
  const emilia = await open();
  const step = Promise.withResolvers();
  provider.at.terminal = [step.promise];
  await emilia.ask("POST /messages", { channel: guri.channelId("terminal"), text: "@guri go" });
  await until(() => guri.turns.size && provider.at.terminal.length === 0);
  expect((await emilia.ask("POST /restart", {})).text).toContain("opens again");
  expect(await emilia.status("POST /restart", {})).toBe(409);
  await Bun.sleep(700);
  expect(restarts).toBe(0);
  provider.at.terminal.push("done");
  const before = provider.requests.length;
  step.resolve([["call", { path: "GET /channels" }]]);
  await until(() => restarts === 1);
  expect(texts()).toEqual(["@guri go"]);

  const { dir } = guri;
  guri.close();
  close(guri);
  guri = openGuri(dir);
  guri.pump();
  await until(() => texts().length === 2);
  expect(texts()).toEqual(["@guri go", "done"]);
  expect(provider.requests.length).toBe(before + 1);
});

test("a step that does not end does not stop it", async () => {
  const emilia = await open();
  provider.at.terminal = [new Promise(() => {})];
  await emilia.ask("POST /messages", { channel: guri.channelId("terminal"), text: "@guri go" });
  await until(() => guri.turns.size);
  const { sleep } = Bun;
  const limit = spyOn(Bun, "sleep").mockImplementation((ms) => sleep(ms === 10_000 ? 50 : ms));
  try {
    await emilia.ask("POST /restart", {});
    await until(() => restarts === 1);
  } finally { limit.mockRestore(); }
});

test("it does not close if it could not open again, and says why", async () => {
  const emilia = await open();
  guri.check = async () => "the plugin z is broken";
  await expect(emilia.ask("POST /restart", {})).rejects.toThrow("nothing changed, because guri would not open again: the plugin z is broken");
  expect([guri.stopped, restarts]).toEqual([false, 0]);
});

test.each([["POST /restart", {}], ["POST /reset", { name: "emilia" }], ["PUT /username", { name: "emma" }]])("%s changes nothing if guri could not open again", async (path, input) => {
  const emilia = await open();
  await emilia.ask("POST /messages", { channel: guri.channelId("terminal"), text: "hello" });
  guri.check = async () => "the plugin z is broken";
  await expect(emilia.ask(path, input)).rejects.toMatchObject({ status: 409, message: "nothing changed, because guri would not open again: the plugin z is broken" });
  guri.check = async () => undefined;
  const { copy: code } = await emilia.ask("POST /encryption", { password: PASSWORD });
  await emilia.ask("PUT /encryption", { code }); // with no keychain
  await expect(emilia.ask(path, input)).rejects.toThrow("put it in GURI_KEY, in the environment of the server");
  await Bun.sleep(700);
  expect([guri.stopped, restarts, texts(), existsSync(join(guri.dir, "before-reset")), existsSync(join(guri.dir, "renaming.json"))]).toEqual([false, 0, ["hello"], false, false]);
});

test("of two that ask at once, only one starts from zero", async () => {
  const emilia = await open();
  const { promise, resolve } = Promise.withResolvers();
  guri.check = () => promise;
  const both = [1, 2].map(() => emilia.ask("POST /reset", { name: "emilia" }).then(() => "done", ({ message }) => message));
  await Bun.sleep(100);
  resolve();
  expect((await Promise.all(both)).sort()).toEqual(["done", "the gateway is closing"]);
  expect(existsSync(join(guri.dir, "before-reset-2"))).toBe(false);
});

test("who is not the owner does not read why", async () => {
  await open();
  guri.check = async () => "something of the owner";
  await expect((await client(guri).login("ana")).ask("PUT /username", { name: "bea" })).rejects.toThrow("nothing changed, because guri would not open again. Tell its owner");
});

test("it does not lose a key that was only typed in the terminal", async () => {
  const emilia = await open();
  addPlugin(guri.dir, "moon", "export const ask = () => {};", { "provider/moon/ask": { function: "ask", help: "answers", models: ["moon"], key: { name: "moon-key-for-tests", title: "key of the moon", url: "https://moon.test", env: "MOON_KEY_FOR_TESTS" } } });
  guri.readPaths();
  guri.keys["moon-key-for-tests"] = "typed";
  await expect(emilia.ask("POST /restart", {})).rejects.toThrow("the key of the moon was only typed in the terminal and would be lost. Open the gateway again there, with it in MOON_KEY_FOR_TESTS");
  expect(guri.stopped).toBe(false);
  process.env.MOON_KEY_FOR_TESTS = "typed";
  try { await emilia.ask("POST /restart", {}); } finally { delete process.env.MOON_KEY_FOR_TESTS; }
  await until(() => restarts === 1);
});

test("the check says which plugin is wrong, and passes without one that is left out", async () => {
  await open();
  const wrong = async (code, manifest) => {
    addPlugin(guri.dir, "zed", code, manifest);
    const said = await tryOut(guri.dir).then(() => "", ({ message }) => message);
    rmSync(join(guri.dir, "plugins", "zed"), { recursive: true });
    return said;
  };
  const answers = { function: "ask", help: "answers", models: ["zed"] };
  expect(await wrong("export const ask = (;", { "provider/zed/ask": answers })).toStartWith("the plugin zed: ");
  expect(await wrong("throw new Error('no moon'); export const ask = () => {};", { "provider/zed/ask": answers })).toBe("the plugin zed: no moon");
  const said = spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(await wrong("export const ask = () => {};", { "agent/system/ask": answers })).toBe("");
    expect(await wrong("export const ask = () => {};", { "provider/zed/ask": {} })).toBe("");
    expect(said.mock.calls.map(([text]) => text)).toEqual([expect.stringContaining("guri opens without the plugin zed: system is"), expect.stringContaining("guri opens without the plugin zed: plugin.json of zed")]);
  } finally { said.mockRestore(); }
});
