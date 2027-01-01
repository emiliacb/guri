/** The port of the gateway, with the page that it gives, and the web on a server apart, in another process, that passes everything on. */
import { afterAll, expect, test } from "bun:test";
import { cpSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isSafe } from "../../src/client.js";
import { openUi } from "../../src/gateway.js";
import { serve } from "../../src/server.js";
import { ROOT, client, createGateway, createGuri, newPort, say, until } from "../setup.js";

const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob:; media-src http: https:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
const guri = createGateway();
const closing = [() => guri.close()];
afterAll(() => closing.forEach((close) => close()));

/** A gateway with something else in its config.json. */
function gatewayWith(settings, plugins) {
  const other = createGuri();
  other.saveConfig(other.config = { ...other.config, plugins, server: { listen: `127.0.0.1:${newPort()}`, ...settings } });
  other.close = serve(other);
  closing.push(() => other.close());
  return other;
}
/** The web of a gateway on a server apart, in another process. Its code is a copy, because it opens again, and cuts its streams, when something changes in the plugins, and other tests change them. */
async function webOf(far, port) {
  const code = join(far.dir, "code");
  for (const folder of ["src", "plugins"]) cpSync(join(ROOT, folder), join(code, folder), { recursive: true });
  const server = Bun.spawn([process.execPath, "--preload", join(ROOT, "tests", "orphan.js"), join(code, "src", "main.js"), "wui", "--dir", far.dir, "--url", `http://${far.config.server.listen}`], { stdout: "ignore", stderr: "inherit", env: { ...process.env, GURI_LISTEN: `127.0.0.1:${port}` } });
  closing.push(() => server.kill());
  await until(() => fetch(`http://127.0.0.1:${port}`).then(({ ok }) => ok, () => false), "the page is served", 10_000);
  return server;
}
const status = async (url, headers) => (await fetch(url, { headers })).status;
/** The addresses that a gateway sees in the logins of guests from now on. */
function addressesOf(one) {
  const { checkInLine } = one.sessions;
  const seen = [];
  one.sessions.checkInLine = (address, check) => {
    seen.push(address);
    return checkInLine.call(one.sessions, address, check);
  };
  return seen;
}
const wrong = (to, headers) => client(to).raw("POST /sessions", { name: "nobody", password: "no" }, headers).then((response) => response.status);

test("what breaks out of the API is an answer in JSON too, and is kept", async () => {
  const { names } = guri.plugins;
  guri.plugins.names = () => { throw new TypeError("no folder"); };
  const response = await fetch(guri.url).finally(() => { guri.plugins.names = names; });
  expect([response.status, (await response.json()).error]).toEqual([500, expect.stringContaining("Something broke here")]);
  expect(guri.errors.all()).toMatchObject([{ path: "the web", text: "no folder" }]);
  expect(await status(guri.url)).toBe(200);
});

test("the gateway gives the page of the UI for the browser, with only its files and a policy that lets nothing else in", async () => {
  const page = await fetch(guri.url);
  expect([page.status, page.headers.get("content-type"), page.headers.get("content-security-policy")]).toEqual([200, "text/html; charset=utf-8", CSP]);
  expect(await page.text()).toContain("/plugins/wui/page.js");
  for (const file of ["/ui.js", "/client.js", "/navigation.js", "/keys.js", "/sidebar.js", "/view.js", "/jobs.js", "/words.js", "/center.js", "/question.js", "/editing.js", "/quoting.js", "/writing.js", "/links.js", "/changes.js", "/places.js", "/secrets.js", "/seek.js", "/options.js", "/machines.js", "/thread.js", "/markdown.js", "/who.js", "/peeks.js", "/works.js", "/plugins/wui/page.css", "/plugins/wui/sdk.js", "/plugins/wui/rubric.js", "/plugins/wui/rubric.css", "/plugins/wui/menu.js", "/plugins/wui/worker.js", "/plugins/wui/tooltip.js", "/plugins/wui/icons/more.svg"]) expect([file, await status(guri.url + file)]).toEqual([file, 200]);
  for (const file of ["/guri.js", "/src/guri.js", "/config.json", "/plugins/wui/plugin.json", "/plugins/wui/sdk/package.json", "/plugins/wui/sdk/build.js", "/plugins/../config.json", "/%2e%2e/config.json"]) expect([file, await status(guri.url + file)]).toEqual([file, 404]);
  const api = await fetch(`${guri.url}/health`);
  expect([await api.json(), api.headers.get("content-security-policy"), api.headers.get("x-content-type-options")]).toEqual([{ ok: true }, CSP, "nosniff"]);
  expect((await fetch(`${guri.url}/plugins/wui/worker.js`)).headers.get("service-worker-allowed")).toBe("/");
});

test("the page can be installed as an app, with an icon that is there", async () => {
  const [, path] = (await (await fetch(guri.url)).text()).match(/rel="manifest" href="([^"]+)"/);
  const manifest = await fetch(guri.url + path);
  expect(manifest.headers.get("content-type")).toBe("application/manifest+json");
  const { icons, start_url } = await manifest.json();
  expect(new URL(start_url, guri.url + path).pathname).toBe("/");
  for (const { src, type } of icons) {
    const icon = await fetch(new URL(src, guri.url + path));
    expect([icon.status, icon.headers.get("content-type")]).toEqual([200, type]);
  }
});

test("the port only answers to its own address, and to nobody for being in a browser", async () => {
  const { host } = new URL(guri.url);
  expect(await status(guri.url, { host: `evil.com:${host.split(":")[1]}` })).toBe(403);
  expect(await status(`${guri.url}/health`, { origin: "http://evil.com" })).toBe(403);
  expect(await status(`${guri.url}/health`, { origin: guri.url })).toBe(200);
  expect(await status(`${guri.url}/health`, { host: "healthcheck.example.com" })).toBe(200);
  const emilia = await client(guri.url).login("emilia");
  expect(await emilia.status("GET /channels")).toBe(200);
  expect(await status(`${guri.url}/channels`, { cookie: `token=${emilia.token}` })).toBe(401);
  expect(await status(`${guri.url}/channels?token=${emilia.token}`)).toBe(401);
});

test("a page of any other address reads the name of the gateway, and nothing more", async () => {
  const emilia = await client(guri.url).login("emilia");
  await emilia.ask("PUT /name", { name: "Office" });
  const from = { origin: "https://guri.example.com" };
  const asked = (method, path, headers) => fetch(guri.url + path, { method, headers: { ...from, ...headers } });
  const allowed = ({ headers }) => [...headers.keys()].filter((name) => name.startsWith("access-control-"));
  const name = await asked("GET", "/name");
  expect([name.status, await name.json(), name.headers.get("access-control-allow-origin"), allowed(name)]).toEqual([200, { name: "Office" }, "*", ["access-control-allow-origin"]]);
  expect(await status(`${guri.url}/name`, { ...from, host: "evil.com" })).toBe(403);
  const token = { authorization: `Bearer ${emilia.token}` };
  for (const [method, path] of [["GET", "/"], ["GET", "/ui.js"], ["GET", "/health"], ["GET", "/paths"], ["GET", "/channels"], ["GET", "/settings"], ["GET", "/names"], ["GET", "/name/"], ["GET", "/nothing"], ["PUT", "/name"], ["POST", "/name"], ["POST", "/sessions"], ["OPTIONS", "/name"], ["OPTIONS", "/channels"]]) {
    const response = await asked(method, path, token);
    expect([method, path, response.status, allowed(response)]).toEqual([method, path, 403, []]);
  }
  await emilia.ask("PUT /name", { name: "" });
  expect(await (await asked("GET", "/name")).json()).toEqual({});
});

test("the page can only reach its gateway and the workspaces that its cookie has, and odd text there adds nothing", async () => {
  const { port } = new URL(guri.url);
  const reach = async (value, name = `guri-workspaces-${port}`, path = "/") => {
    const policy = (await fetch(guri.url + path, { headers: value === undefined ? {} : { cookie: `a=b; ${name}=${value}; c=d` } })).headers.get("content-security-policy");
    const [reached] = policy.match(/connect-src [^;]*/);
    expect(policy.replace(reached, "connect-src 'self'")).toBe(CSP);
    return reached.split(" ").slice(1);
  };
  expect(await reach()).toEqual(["'self'"]);
  expect(await reach("")).toEqual(["'self'"]);
  expect(await reach("https://guri.example.com")).toEqual(["'self'", "https://guri.example.com"]);
  expect(await reach("https://guri.example.com:8443|http://127.0.0.1:4822")).toEqual(["'self'", "https://guri.example.com:8443", "http://127.0.0.1:4822"]);
  for (const odd of ["*", "https:", "https://*", "https://*.example.com", "https://a.com:*", "https://a.com/path", "https://a.com/", "https://a.com https://b.com", "https://a.com, script-src *", "https://a.com%3B script-src *", "https://a.com'", "https://me@a.com", "https://A.com", "https://a.com:99999", "https://a..com", "http://a.com", "ws://a.com", "data:", "'unsafe-inline'", "javascript:1", "https://[::1]"]) expect([odd, await reach(odd)]).toEqual([odd, ["'self'"]]);
  expect(await reach("https://a.com;script-src *")).toEqual(["'self'"]);
  expect(await reach("*|https://guri.example.com|https://*")).toEqual(["'self'", "https://guri.example.com"]);
  expect(await reach("https://guri.example.com", "guri-workspaces-1")).toEqual(["'self'"]);
  expect(await reach("https://guri.example.com", undefined, "/health")).toEqual(["'self'"]);
});

test("a public address is accepted, the web can be off, and without a UI for the browser there is no port", async () => {
  const named = gatewayWith({ url: "https://guri.example.com" });
  const local = `http://${named.config.server.listen}`;
  expect(named.url).toBe("https://guri.example.com");
  expect(await status(local, { host: "guri.example.com", origin: "https://guri.example.com" })).toBe(200);
  expect(await status(local, { host: "other.example.com" })).toBe(403);

  const apart = gatewayWith({ web: false });
  expect([await status(`http://${apart.config.server.listen}/`), await status(`http://${apart.config.server.listen}/health`)]).toEqual([404, 200]);
  const closed = gatewayWith({ web: false, listen: undefined });
  expect(closed.url).toBeUndefined();
  expect(await client(closed).status("GET /health")).toBe(200);
});

test("without https nobody but this computer gets in, and the gateway goes on with its file", async () => {
  for (const settings of [{ url: "http://guri.example.com" }, { url: ["https://guri.example.com", "http://192.168.1.7:4821"] }]) {
    const open = gatewayWith(settings);
    expect(open.url).toBeUndefined();
    await expect(fetch(`http://${open.config.server.listen}/health`)).rejects.toThrow();
    expect(await client(open).status("GET /health")).toBe(200);
  }
  await expect(openUi("tui", guri.dir, "http://server:4821")).rejects.toThrow("without https");
  for (const [address, is] of [["http://localhost:1", true], ["http://127.0.0.1", true], ["http://[::1]:1", true], ["https://server", true], ["http://localhost.example.com", false], ["http://127.0.0.1.example.com", false], ["server:4821", false]]) expect([address, isSafe(address)]).toEqual([address, is]);
});

test("the folder of the data is only of who opened the gateway", () => {
  expect(statSync(guri.dir).mode & 0o777).toBe(0o700);
});

test("only the file of the gateway and a server that the owner named say for whom they ask", async () => {
  const from = { "x-forwarded-for": "10.9.9.9" };
  const seen = addressesOf(guri);
  expect([await wrong(guri.url, from), await wrong(guri, from)]).toEqual([401, 401]);
  expect(seen).toEqual(["127.0.0.1", "10.9.9.9"]);
  guri.sessions.waits.clear();

  const behind = gatewayWith({ proxies: ["127.0.0.1"] });
  const passed = addressesOf(behind);
  expect(await wrong(`http://${behind.config.server.listen}`, { "x-forwarded-for": "10.1.1.1, 10.9.9.9" })).toBe(401);
  expect(passed).toEqual(["10.9.9.9"]);
});

test("behind a proxy that nobody can name, GURI_PROXIED says which of its headers has the address of the client", async () => {
  const behind = gatewayWith({});
  const seen = addressesOf(behind);
  const headers = { "x-forwarded-for": "10.1.1.1, 10.9.9.9", "x-real-ip": "10.2.2.2" };
  try {
    for (const proxied of ["", "1", "x-real-ip", "cf-connecting-ip"]) {
      process.env.GURI_PROXIED = proxied;
      expect(await wrong(`http://${behind.config.server.listen}`, headers)).toBe(401);
      behind.sessions.waits.clear();
    }
  } finally { delete process.env.GURI_PROXIED; }
  expect(seen).toEqual(["127.0.0.1", "10.9.9.9", "10.2.2.2", "127.0.0.1"]);
});

test("the start of a server takes the header of its platform", () => {
  const bin = join(guri.dir, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "guri"), '#!/bin/sh\necho "$GURI_PROXIED"\n', { mode: 0o755 });
  const proxied = (env) => Bun.spawnSync(["sh", join(ROOT, "deploy", "start.sh")], { env: { PATH: `${bin}:/usr/bin:/bin`, ...env } }).stdout.toString().trim();
  expect([{ RENDER: "true" }, { RAILWAY_ENVIRONMENT_ID: "one" }, {}, { RENDER: "true", GURI_PROXIED: "1" }].map(proxied)).toEqual(["cf-connecting-ip", "x-real-ip", "", "1"]);
});

test("the web on a server apart passes on the login, the messages, the images and the stream of two people, and goes on when either opens again", async () => {
  const far = gatewayWith({ proxies: ["127.0.0.1"] }, { wui: { proxies: ["127.0.0.1"] } });
  const port = newPort();
  const web = `http://127.0.0.1:${port}`;
  const server = await webOf(far, port);
  expect((await fetch(web)).headers.get("content-security-policy")).toBe(CSP);
  expect(await status(`${web}/health`, { origin: "http://evil.com" })).toBe(403);
  expect(await status(`${web}/name`, { origin: "http://evil.com" })).toBe(200);

  const seen = addressesOf(far);
  expect(await wrong(web, { "x-forwarded-for": "10.0.0.1" })).toBe(401);
  expect(seen).toEqual(["10.0.0.1"]);
  const [emilia, ana] = [await client(web).login("emilia"), await client(web).login("ana")];
  expect(far.sql("SELECT count(*) AS open FROM sessions")).toEqual([{ open: 2 }]);

  await emilia.listen();
  await ana.listen();
  const terminal = far.channelId("terminal");
  const { id } = await emilia.ask("POST /messages", { channel: "terminal", text: "from the web" });
  await ana.ask("POST /messages", { channel: "@guri", text: "only for guri" });
  await until(() => ["from the web", "only for guri"].every((text) => ana.of("message").some((message) => message.content.text === text)), "the messages of ana");
  expect(emilia.of("message").map((message) => [message.id, message.content.text])).toEqual([[id, "from the web"]]);
  expect((await ana.ask(`GET /messages?channel=${terminal}`)).map(({ content }) => content.text)).toContain("from the web");

  const mark = (await emilia.ask("POST /images", { data: JPEG })).text;
  await emilia.ask("POST /messages", { channel: "terminal", text: mark });
  const image = await ana.raw(`GET /images/${mark.slice(7, -1)}`);
  expect([image.status, image.headers.get("content-type"), Buffer.from(await image.arrayBuffer()).toString("base64")]).toEqual([200, "image/jpeg", JPEG]);

  // The gateway opens again: the server apart stays, says that it is not there, and the stream goes on from where it was.
  const last = far.lastId();
  far.close();
  await emilia.ended;
  const down = await emilia.raw("GET /channels");
  expect([down.status, await down.text()]).toEqual([502, "the gateway is not running"]);
  far.close = serve(far);
  await say(far, "while the gateway was away");
  await emilia.listen(last);
  await until(() => emilia.of("message").some(({ content }) => content?.text === "while the gateway was away"), "what it missed");

  // The server apart opens again: it kept nothing, so the same token goes on.
  const again = far.lastId();
  server.kill();
  await server.exited;
  await emilia.ended;
  await say(far, "while the web was away");
  await webOf(far, port);
  await emilia.listen(again);
  await until(() => emilia.of("message").some(({ content }) => content?.text === "while the web was away"), "what it missed again");
  expect(await ana.status("GET /channels")).toBe(200);
  for (const one of [emilia, ana]) one.stop();
}, 40_000);

test("a stream with nothing to say stays open, with a line every so often, also through the server apart", async () => {
  const port = newPort();
  await webOf(guri, port);
  const { token } = await client(guri).login("ana");
  const stop = new AbortController();
  const quiet = async (url) => {
    let got = "";
    const response = await fetch(`${url}/events`, { signal: stop.signal, headers: { authorization: `Bearer ${token}` } });
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) if ((got += chunk).includes(": still here\n\n")) return got.match(/^event: /gm).length;
    return "it was cut";
  };
  const rows = await Promise.all([quiet(guri.url), quiet(`http://127.0.0.1:${port}`)]); // Bun closes a silent connection after 10 s, and the line comes after 15
  expect(rows).toEqual([rows[0], rows[0]]);
  expect(rows[0]).toBeGreaterThan(2);
  stop.abort();
}, 25_000);
