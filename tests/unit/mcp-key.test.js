import { afterAll, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { openRemote } from "../mcp-remote.js";
import { client, createGateway } from "../setup.js";

const SECRET = "sk-THE-SECRET-OF-EMILIA";
const guri = createGateway();
const fake = openRemote();
const emilia = await client(guri).login("emilia");
afterAll(async () => {
  for (const { name } of (await emilia.ask("GET /mcp/servers")).servers) await emilia.ask(`DELETE /mcp/servers/${name}`);
  fake.close();
  guri.close();
});
const give = (name, secret) => emilia.ask(`PUT /agents/emilia/accounts/${encodeURIComponent(`mcp/${name}`)}`, { secret });
const options = async () => (await emilia.ask("GET /settings?section=plugins/mcp")).sections.flatMap(({ groups }) => groups.flatMap((group) => group.options)).filter(({ name }) => name.startsWith("mcp."));
const asked = async () => (await options()).map(({ title, value }) => [title, value]);
/** As a screen does it with what an option says. */
const change = ({ path, input: { name, model, ...input } }, more) => emilia.ask(path.replace(":name", name).replace(":model", encodeURIComponent(model)), { ...input, ...more });
const run = async (server, tool = "echo") => (await emilia.ask(`POST /mcp/servers/${server}/tools/${tool}`, { input: { said: "hi" } })).text;

test("a server that needs a key gets it on the screen of its person, and nobody else sees it", async () => {
  expect((await emilia.ask("POST /mcp/servers", { name: "shop", url: fake.url, key: "Authorization" })).text).toContain("Added shop, but the MCP server shop needs a key. emilia has to write it in the settings, in Tools from other services");
  expect(await asked()).toEqual([["The key of shop", false]]);
  await expect(run("shop")).rejects.toThrow("needs a key");

  fake.key = `Bearer ${SECRET}`;
  await change((await options())[0].change, { secret: SECRET });
  expect(await asked()).toEqual([["The key of shop", true]]);
  expect(JSON.stringify([await options(), await emilia.ask("GET /mcp/keys")])).not.toContain(SECRET);
  expect(await run("shop")).toContain("you said hi");
  await change((await options())[0].remove.change);
  expect(await asked()).toEqual([["The key of shop", false]]);
  await expect(run("shop")).rejects.toThrow("needs a key");
  await emilia.ask("DELETE /mcp/servers/shop");
  expect(await asked()).toEqual([]);
});

test("the key goes in the header that the server wants, and one that it does not accept is said without showing it", async () => {
  fake.key = `Bearer ${SECRET}`;
  await expect(emilia.ask("POST /mcp/servers", { name: "none", url: fake.url })).rejects.toThrow("it needs a key");
  await emilia.ask("POST /mcp/servers", { name: "far", url: fake.url, key: "Authorization" });
  await give("far", "wrong");
  await expect(run("far")).rejects.toThrow("it does not accept the key. Its person changes it in the settings, in Tools from other services");
  await give("far", SECRET);
  expect(await run("far")).toContain("you said hi");

  Object.assign(fake, { key: SECRET, header: "x-api-key" });
  await emilia.ask("POST /mcp/servers", { name: "other", url: fake.url, key: "X-API-Key" });
  await give("other", SECRET);
  expect(await run("other")).toContain("you said hi");
});

test("a key is never taken for its name", async () => {
  for (const key of ["ghp_a1b2c3d4e5f6", "sk-ant-1234", "0123456789abcdef0123", "Bearer abc", "A B"]) await expect(emilia.ask("POST /mcp/servers", { name: "x", url: fake.url, key })).rejects.toThrow(/key (has to be|is) the name/);
  for (const key of ["GITHUB_PERSONAL_ACCESS_TOKEN", "API_KEY_2"]) await emilia.ask("POST /mcp/servers", { name: key.toLowerCase(), url: fake.url, key });
});

test("no file of the data has the key", () => {
  const files = readdirSync(guri.dir).filter((name) => /\.db|\.json/.test(name));
  expect(files).toContain("mcp.json");
  for (const file of files) expect(readFileSync(join(guri.dir, file)).includes(SECRET), file).toBe(false);
});
