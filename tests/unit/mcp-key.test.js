import { afterAll, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { openRemote } from "../mcp-remote.js";
import { ROOT, client, createGateway, provider, say } from "../setup.js";

const SECRET = "sk-THE-SECRET-OF-EMILIA";
const command = [process.execPath, join(ROOT, "tests", "mcp-program.js"), "good"];
const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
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

test("a bot adds a server that needs a key, its person gives it on their screen, and nobody else sees it", async () => {
  provider.answers = [[call("POST /mcp/servers", { name: "shop", command, key: "SHOP_TOKEN" })], "done"];
  await say(guri, "@guri add my shop");
  const [{ content }] = provider.requests.at(-1).messages.at(-1).content;
  expect(content).toContain("Added shop, but the MCP server shop needs a key. emilia has to write it in the settings, in Tools from other services");
  expect(await asked()).toEqual([["The key of shop", false]]);
  await expect(run("shop")).rejects.toThrow("needs a key");

  await change((await options())[0].change, { secret: SECRET });
  expect(await asked()).toEqual([["The key of shop", true]]);
  expect(JSON.stringify([await options(), await emilia.ask("GET /mcp/keys")])).not.toContain(SECRET);
  expect(await run("shop", "env")).toContain('"SHOP_TOKEN":"[the key]"');
  await give("shop", "ANOTHER-SECRET");
  expect(await run("shop", "env")).toContain('"SHOP_TOKEN":"[the key]"'); // with the new one, or it would be seen
  await change((await options())[0].remove.change);
  expect(await asked()).toEqual([["The key of shop", false]]);
  await expect(run("shop")).rejects.toThrow("needs a key");
  await change((await options())[0].change, { secret: SECRET });
  expect(await run("shop")).toContain("you said hi");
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
  for (const key of ["GITHUB_PERSONAL_ACCESS_TOKEN", "API_KEY_2"]) await emilia.ask("POST /mcp/servers", { name: key.toLowerCase(), command, key });
});

test("a secret in the command or in its environment is not added, and what only looks like one is", async () => {
  const add = (more, name = "x") => emilia.ask("POST /mcp/servers", { name, command, ...more });
  for (const env of [{ GITHUB_TOKEN: "abc" }, { API_KEY: "1" }, { DB: "postgres://me:pass@localhost/db" }, { WHAT: "ghp_abcdefghijklmnop" }]) await expect(add({ env })).rejects.toThrow("that has a secret in it");
  for (const more of [["--api-key=abc"], ["--token", "abc"], ["postgres://me:pass@localhost/db"], ["sk-ant-abcdefghijklm"], ["--header", "Bearer abc"]]) await expect(add({ command: [...command, ...more] })).rejects.toThrow("that has a secret in it");
  await add({ command: [...command, join(guri.dir, "pids"), "--max-tokens", "5", "--key-file=", "https://example.com/a?b=c", "0123456789abcdef0123456789abcdef"], env: { REGION: "eu", MONKEY: "yes", TOKENS: "5" } }, "fine");
  await add({ command: ["sh", "-c", `exec "$0" "$1" good --token "$THE_TOKEN"`, ...command.slice(0, 2)], key: "THE_TOKEN" }, "argument");
  await give("argument", SECRET);
  expect(await run("argument")).toContain("you said hi");
});

test("no file of the data has the key", () => {
  const files = readdirSync(guri.dir).filter((name) => /\.db|\.json/.test(name));
  expect(files).toContain("mcp.json");
  for (const file of files) expect(readFileSync(join(guri.dir, file)).includes(SECRET), file).toBe(false);
});
