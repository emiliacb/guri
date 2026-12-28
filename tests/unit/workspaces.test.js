/** The list of the gateways of a person, with two of them. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createSecrets } from "../desktop.js";
import { newFolder } from "../folders.js";
import { PASSWORD, client, createData, createGateway } from "../setup.js";
import { connect, nameFor } from "../../src/client.js";
import "../../src/plugins.js"; // guri/ui, for the plugin
import { createWorkspaces } from "../../src/workspaces.js";

const { createRow } = await import("../../plugins/tui/workspaces.js"); // plugins.js says first what guri/ui is

const [one, two] = [createGateway(createData()), createGateway(createData())];
const dir = newFolder();
/** The keychain that says which token is of which address, in memory. */
const secrets = createSecrets();
const workspaces = createWorkspaces(dir, secrets, "desktop");
const heard = []; // what arrives to each gateway with a session

/** A server in front of a gateway that writes down the session of each request. */
function watched(guri) {
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(request) {
    const { pathname } = new URL(request.url);
    heard.push({ to: server.url.origin, token: request.headers.get("authorization")?.slice(7) });
    return fetch(guri.url + pathname, { method: request.method, headers: { authorization: request.headers.get("authorization") ?? "" }, body: request.method === "GET" ? undefined : await request.text() });
  } });
  return server;
}
const doors = [];
async function add(text, person = "emilia", password = PASSWORD) {
  const { code, ...found } = await workspaces.find(text);
  const gateway = connect({ url: found.address });
  if (code) await gateway.call("PUT /agents/:name/password", { name: person, password, code });
  await workspaces.session(found.address).keep((await gateway.call("POST /sessions", { name: person, password, device: "a test" })).token);
  workspaces.put({ ...found, person });
}

beforeAll(() => { doors.push(watched(one), watched(two)); });
afterAll(() => {
  for (const door of doors) door.stop(true);
  one.close();
  two.close();
});

test("it adds them with an address or an invitation, and the file has no token", async () => {
  await client(one).login("emilia").then((me) => me.ask("PUT /name", { name: "Office" }));
  const [first, second] = doors.map(({ url }) => url.origin);
  await add(first);
  const { code } = await (await client(two).login("emilia")).ask("POST /invites", { name: "bea" });
  await add(`Come! ${second}/#invite=${code.split("=").at(-1)}`, "bea", "a new password");
  expect(workspaces.list()).toEqual([{ name: "Office", address: first, person: "emilia" }, { name: "This computer", address: second, person: "bea" }]);
  const text = readFileSync(join(dir, "workspaces.json"), "utf8");
  for (const token of secrets.kept.values()) expect(text).not.toContain(token);
  expect(statSync(join(dir, "workspaces.json")).mode & 0o777).toBe(0o600);
});

test("the session of one never goes to another", async () => {
  const [first, second] = doors.map(({ url }) => url.origin);
  const [a, b] = await Promise.all([first, second].map((address) => workspaces.session(address).read()));
  expect(a).not.toBe(b);
  await workspaces.find(first);
  expect(await (await workspaces.leave(second)).closed).toBe(true);
  expect(heard.filter(({ to, token }) => (to === first && token === b) || (to === second && token === a))).toEqual([]);
  expect(heard.some(({ to, token }) => to === second && token === b)).toBe(true);
  expect(await client(two, b).status("GET /agents")).toBe(401);
  expect(await client(one, a).status("GET /settings")).toBe(200);
  expect(await workspaces.session(second).read()).toBeNull();
});

test("one that does not answer stays until the person leaves it, and does not stop the others", async () => {
  const address = "http://127.0.0.1:1";
  workspaces.put({ name: "Gone", address, person: "emilia" });
  await workspaces.session(address).keep("a token");
  expect(workspaces.list().map(({ name }) => name)).toEqual(["Office", "Gone"]);
  workspaces.toFront(address);
  expect(workspaces.front().name).toBe("Gone");
  expect(createWorkspaces(dir, secrets, "tui").front()).toBeUndefined(); // each screen has its own in front
  expect(await (await workspaces.leave(address)).closed).toBe(false);
  expect(workspaces.front()).toBeUndefined();
  await expect(workspaces.find(address)).rejects.toThrow("http://127.0.0.1:1 does not answer");
});

test("an answer that is not the one of a guri is of one that does not answer", async () => {
  const answers = [new Response("<h1>Bad gateway</h1>", { status: 502 }), Response.json({ ok: true }, { status: 503 }), new Response("<h1>Hello</h1>")];
  const proxy = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => answers.shift() });
  const said = [];
  while (answers.length) said.push(await workspaces.reach(proxy.url.origin).catch(({ away, message }) => `${away} ${message.replace(proxy.url.origin, "it")}`));
  proxy.stop(true);
  expect(said).toEqual(["true it does not answer", "true it does not answer", "true there is no guri at it"]);
});

test("the name of a gateway writes no sequence in the terminal", () => {
  const row = createRow({ list: () => [{ name: "Of\x1b]0;evil\x07fice", address: "/a" }], front: "/a" });
  expect(row.name()).not.toMatch(/[\x00-\x1f]/);
});

test("a gateway without a name of its own is this computer, or its address", () => {
  expect(["/a/guri.sock", "http://127.0.0.1:4821", "http://localhost:1", "https://guri.example.com", "https://guri.example.com:8443"].map(nameFor)).toEqual(["This computer", "This computer", "This computer", "guri.example.com", "guri.example.com:8443"]);
});

test("two of this computer without a name have their port too, which is not saved", async () => {
  const list = createWorkspaces(newFolder(), createSecrets(), "desktop");
  list.put({ address: "http://127.0.0.1:4821", person: "emilia" });
  list.put({ name: "Office", address: "http://127.0.0.1:4822" });
  const names = () => list.list().map(({ name }) => name);
  expect(names()).toEqual(["This computer", "Office"]);
  list.put({ address: "/a/guri.sock" });
  list.put({ address: "http://localhost:4823" });
  expect(names()).toEqual(["This computer 4821", "Office", "This computer", "This computer 4823"]);
  list.put({ address: "http://127.0.0.1:4821", person: "ana" });
  for (const address of ["/a/guri.sock", "http://localhost:4823"]) await list.leave(address);
  expect(names()).toEqual(["This computer", "Office"]);
});

test("only the ones with the same name have their host too, or their port on this computer", () => {
  const list = createWorkspaces(newFolder(), createSecrets(), "desktop");
  list.put({ name: "Office", address: "https://guri.example.com" });
  list.put({ name: "Home", address: "https://home.example.com" });
  const names = () => list.list().map(({ name }) => name);
  expect(names()).toEqual(["Office", "Home"]);
  list.put({ name: "Office", address: "https://other.example.com:8443" });
  list.put({ name: "Office", address: "http://127.0.0.1:4822" });
  expect(names()).toEqual(["Office guri.example.com", "Home", "Office other.example.com:8443", "Office 4822"]);
});

test("the name is the one that the gateway says each time, also when it has none, and one that was left does not come back", async () => {
  const list = createWorkspaces(newFolder(), createSecrets(), "desktop");
  let name = "Office";
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => Response.json({ ok: true, name }) });
  const address = server.url.origin;
  list.put(await list.find(address));
  const said = async () => { await list.reach(address); return list.list().map((one) => one.name); };
  expect(await said()).toEqual(["Office"]);
  name = "Har\x1b]0;evil\x07bor\n \u{202e}two ";
  expect(await said()).toEqual(["Har ]0;evil bor two"]);
  name = "x".repeat(100_000);
  expect(await said()).toEqual(["x".repeat(60)]);
  for (name of [{ evil: true }, "", undefined]) expect(await said()).toEqual(["This computer"]);
  await list.leave(address);
  name = "Office";
  expect(await said()).toEqual([]);
  server.stop(true);
});

test("it refuses an address that anybody on the way could read", async () => {
  await expect(workspaces.find("http://guri.example.com")).rejects.toThrow("https");
  await expect(workspaces.find("")).rejects.toThrow("address");
});
