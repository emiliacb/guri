import { afterAll, beforeEach, expect, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CACHED, openRemote } from "../mcp-remote.js";
import { close, createGuri, until } from "../setup.js";

const { fetchFor, isNear } = await import("../../plugins/mcp/remote.js"); // after the setup, which says what "guri" is for a plugin

const emilia = { person: "emilia" };
const guri = createGuri();
const fake = openRemote();
beforeEach(() => Object.assign(fake, { requests: [], sse: false, flood: false, hang: false, redirect: undefined, first: undefined, modern: false }));
afterAll(() => {
  fake.close();
  close(guri);
});
const add = (name, more = {}, who = emilia) => guri.call("POST /mcp/servers", { name, url: fake.url, ...more }, who);
const remove = (server) => guri.call("DELETE /mcp/servers/:server", { server }, emilia);
const echo = async (server, said = "hello") => (await guri.call("POST /mcp/servers/:server/tools/:tool", { server, tool: "echo", input: { said } }, emilia)).text;

test("a server on the network is used in one session, which ends when it is removed", async () => {
  expect((await add("far")).text).toContain("Added far, with 1 tools");
  expect(await echo("far")).toEndWith("you said hello");
  fake.sse = true;
  expect(await echo("far", "a stream")).toEndWith("you said a stream");
  expect(fake.sessions.size).toBe(1);
  const [session] = fake.sessions;
  await remove("far");
  await until(() => fake.closed.includes(session));
});

test("one that forgot the session gets another one, and one that was away is found again", async () => {
  await add("far");
  fake.sessions.clear();
  expect(await echo("far")).toEndWith("you said hello");
  await fake.close();
  await expect(echo("far")).rejects.toThrow("the MCP server far: ");
  fake.open();
  expect(await echo("far")).toEndWith("you said hello");
  await remove("far");
});

test("servers of now and of before are understood, however they answer the first question", async () => {
  const error = (status, code) => (id) => Response.json({ jsonrpc: "2.0", id: code === -32000 ? null : id, error: { code, message: "Bad Request: Server not initialized" } }, { status });
  const answers = {
    bad: error(400, -32000), strict: error(400, -32600), lost: error(404, -32001), words: () => new Response("Missing session ID", { status: 400 }), page: () => new Response("<h1>Not found</h1>", { status: 404 }), broken: () => new Response("oops", { status: 500 }),
    slow: async (id) => { await Bun.sleep(6_000); return error(400, -32000)(id); },
  };
  for (const [name, first] of Object.entries(answers)) {
    fake.first = first;
    await add(name);
    expect(await echo(name, name)).toEndWith(`you said ${name}`);
    await remove(name);
  }
  Object.assign(fake, { modern: true, first: (id) => Response.json({ jsonrpc: "2.0", id, result: { ...CACHED, supportedVersions: ["2026-07-28"], capabilities: { tools: {} } } }) });
  await add("now");
  expect(await echo("now")).toEndWith("you said hello");
  await remove("now");
}, 20_000);

test("one that never answers or sends too much is said", async () => {
  await add("far", { seconds: 1 });
  fake.hang = true;
  await expect(echo("far")).rejects.toThrow("it did not answer in time");
  Object.assign(fake, { hang: false, flood: true });
  await expect(echo("far")).rejects.toThrow("it sent more than 10 MB at once");
  fake.sse = true;
  const before = Date.now();
  await expect(echo("far")).rejects.toThrow("the MCP server far: ");
  expect(Date.now() - before).toBeLessThan(3_000);
  await remove("far");
});

test("the network of the gateway is only for who has it, and nothing leads there from outside", async () => {
  await expect(add("mine", {}, { person: "ana" })).rejects.toMatchObject({ status: 403 });
  const near = ["http://localhost/", "http://127.0.0.1/", "http://[::1]/", "http://[::ffff:10.0.0.1]/", "http://0.0.0.0/", "http://169.254.169.254/latest", "http://192.168.1.1/", "http://172.20.0.1/", "http://2130706433/", "http://[fd00::1]/", "http://100.100.100.100/"];
  expect(await Promise.all(near.map(isNear))).toEqual(near.map(() => true));
  expect(await Promise.all(["http://1.1.1.1/", "http://172.32.0.1/", "http://[2606:4700::1111]/"].map(isNear))).toEqual([false, false, false]);
  const far = fetchFor(false);
  await expect(far(fake.url)).rejects.toThrow("is not https");
  await expect(far(fake.url.replace("http:", "https:"))).rejects.toThrow("leads to the network of the gateway");
  expect(fake.requests.filter(({ method }) => method === "GET")).toEqual([]);
});

test("a redirect does not take a key to another place", async () => {
  const other = openRemote();
  fake.redirect = other.url;
  await expect(add("far")).rejects.toThrow("the MCP server far: ");
  expect(other.requests).toHaveLength(0); // the SDK does not follow one of the server
  const response = await fetchFor(true)(fake.url, { headers: { authorization: "Bearer SECRET", "x-api-key": "SECRET", accept: "text/plain" } });
  expect(response.status).toBe(405);
  expect(other.requests[0].headers.accept).toBe("text/plain");
  expect(JSON.stringify(other.requests)).not.toContain("SECRET");
  await expect(fetchFor(true)(fake.url, { method: "POST", body: "{}" })).rejects.toThrow("sends to another address");
  other.close();
});

test("an address that is wrong or has a secret in it is not added", async () => {
  const wrong = [["ftp://example.com", "has to be an address"], ["example", "has to be an address"], ["https://me:pass@example.com/mcp", "has a secret in it"], ["https://example.com/mcp?apiKey=1234", "has a secret in it"], ["http://1.1.1.1/mcp", "needs https"]];
  for (const [url, problem] of wrong) await expect(add("x", { url })).rejects.toThrow(problem);
  await expect(add("x", { url: undefined, command: ["ls"] })).rejects.toThrow("a program cannot run on the computer of the gateway");
  expect((await guri.call("GET /mcp/servers", {}, emilia)).servers).toEqual([]);
});

test("one of mcp.json that is a program does not run, and the settings say it", async () => {
  const mark = join(guri.dir, "mark");
  writeFileSync(join(guri.dir, "mcp.json"), JSON.stringify([{ person: "emilia", name: "old", command: ["touch", mark] }]));
  await expect(echo("old")).rejects.toThrow("a program cannot run on the computer of the gateway");
  expect((await guri.call("GET /mcp/keys", {}, emilia)).options).toEqual([expect.objectContaining({ title: "old", help: expect.stringContaining("cannot run") })]);
  expect(existsSync(mark)).toBe(false);
  await remove("old");
});

test("a bot adds no address of the computer of the gateway", async () => {
  await expect(add("near", {}, { ...emilia, tool: true, starter: "emilia", asked: "person" })).rejects.toThrow("you cannot add it");
});
