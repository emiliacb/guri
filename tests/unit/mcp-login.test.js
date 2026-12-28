import { afterAll, beforeEach, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { openRemote } from "../mcp-remote.js";
import { client, close, createGateway, createGuri, provider, say } from "../setup.js";

const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
const guri = createGateway();
const fake = openRemote();
const emilia = await client(guri).login("emilia");
beforeEach(() => Object.assign(fake, { oauth: true, closedToOthers: false, issuer: undefined }));
afterAll(async () => {
  for (const { name } of (await emilia.ask("GET /mcp/servers")).servers) await emilia.ask(`DELETE /mcp/servers/${name}`);
  fake.close();
  guri.close();
});
const add = async (name) => (await emilia.ask("POST /mcp/servers", { name, url: fake.url })).text;
const run = async (server, said = "hi") => (await emilia.ask(`POST /mcp/servers/${server}/tools/echo`, { input: { said } })).text;
const linkIn = (text) => text.match(/http\S+\/mcp\/login\/\S+/)[0];
const visit = async (url) => {
  const response = await fetch(url, { redirect: "manual" });
  return { status: response.status, to: response.headers.get("location"), text: await response.text(), policy: response.headers.get("content-security-policy") };
};
/** Follows a link as a browser does, up to the page that asks. */
const goThrough = async (link) => visit((await visit((await visit(link)).to)).to);
const yesIn = ({ text }) => guri.url + text.match(/href="(.+?)"/)[1];

test("a person logs in with their browser, and then the server works", async () => {
  provider.answers = [[call("POST /mcp/servers", { name: "notes", url: fake.url })], "done"];
  await say(guri, "@guri add my notes");
  expect(provider.requests.at(-1).messages.at(-1).content[0].content).toContain("you cannot add it"); // no bot adds an address of the computer of the gateway
  const content = await add("notes");
  expect(content).toContain("emilia has to log in to the MCP server notes");
  const link = linkIn(content);
  expect(link).toStartWith(`${guri.url}/mcp/login/`);
  await expect(run("notes")).rejects.toThrow(link); // the same one, and guri is registered once
  expect(fake.clients).toHaveLength(1);
  expect(fake.clients[0]).toMatchObject({ client_name: "guri", grant_types: ["authorization_code", "refresh_token"], redirect_uris: [`${guri.url}/mcp/callback`] });

  const asks = await goThrough(link);
  expect(asks.text).toContain("Is this guri of emilia yours?");
  expect(asks.policy).toContain("frame-ancestors 'none'");
  expect(fake.tokens.size).toBe(0); // nothing is done until they say yes
  await expect(run("notes")).rejects.toThrow("has to log in");
  const logins = async () => (await emilia.ask("GET /settings?section=plugins/mcp")).sections.flatMap(({ groups }) => groups.flatMap(({ options }) => options.filter(({ name }) => name.startsWith("mcp.")).map(({ title, change }) => [title, change.path])));
  expect(await logins()).toEqual([]);
  expect((await visit(yesIn(asks))).text).toContain("emilia can use notes in guri now");
  expect(await run("notes")).toContain("you said hi");
  expect(await logins()).toEqual([["Your login in notes", "DELETE /agents/:name/accounts/:model"]]);
  for (const again of [link, yesIn(asks)]) expect((await visit(again)).status).toBe(410);
});

test("a token that ended is changed once for everybody, and the login goes on", async () => {
  fake.tokens.clear();
  fake.refreshes = [];
  expect((await Promise.all([1, 2, 3].map((said) => run("notes", said)))).map((text) => text.at(-1))).toEqual(["1", "2", "3"]);
  expect(new Set(fake.refreshes).size).toBe(fake.refreshes.length);
  const secrets = [...fake.tokens, fake.refresh, "CLIENT-SECRET"];
  for (const file of readdirSync(guri.dir).filter((name) => /\.db|\.json/.test(name))) for (const secret of secrets) expect(readFileSync(join(guri.dir, file)).includes(secret), file).toBe(false);
  expect(await run("notes", [...fake.tokens].at(-1))).toEndWith("you said [the key]");
});

test("when the server takes the login back, its person is asked for it again", async () => {
  fake.tokens.clear();
  fake.refresh = "ANOTHER";
  const error = await run("notes").catch((thrown) => thrown);
  expect(error.message).toContain("emilia has to log in");
  expect((await visit(yesIn(await goThrough(linkIn(error.message))))).status).toBe(200);
  expect(await run("notes")).toContain("you said hi");
});

test("an answer from another place, one that nobody asked for and one that was refused give nothing", async () => {
  fake.issuer = "https://evil.example.com";
  const before = fake.tokens.size;
  const failed = await visit(yesIn(await goThrough(linkIn(await add("mixed")))));
  expect([failed.status, failed.text.includes("evil")]).toEqual([502, false]);
  expect((await visit(`${guri.url}/mcp/callback?code=x&state=y`)).status).toBe(410);
  const { to } = await visit(linkIn(await add("refused")));
  const refused = await visit(`${guri.url}/mcp/callback?error=access_denied&error_description=%3Cb%3Ebad&state=${new URL(to).searchParams.get("state")}`);
  expect(refused.text).toContain("Nothing was given");
  expect(refused.text).not.toContain("bad");
  expect(fake.tokens.size).toBe(before);
});

test("removing a server ends its login, and one that takes only a key says so", async () => {
  const link = linkIn(await add("short"));
  await emilia.ask("DELETE /mcp/servers/short");
  expect((await visit(link)).status).toBe(410);
  fake.closedToOthers = true;
  await expect(add("closed")).rejects.toThrow("If it takes a key instead of a login, add it with key");
});

test("a gateway without an address for a browser says it", async () => {
  const other = createGuri();
  await expect(other.call("POST /mcp/servers", { name: "x", url: fake.url }, { person: "emilia" })).rejects.toThrow("has no address for a browser");
  close(other);
});
