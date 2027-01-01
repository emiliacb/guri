/** The page when guri cannot be reached: opened then, and open already. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { openClosed } from "../../src/closed.js";
import { createBrowser } from "../browser.js";
import { createGateway, newPort, until } from "../setup.js";

const guri = createGateway();
const port = newPort();
const far = `http://guri.localhost:${port}`; // it is this computer, but its name does not say so
let status; // what the proxy answers instead of the gateway
const start = () => Bun.serve({ port, hostname: "127.0.0.1", idleTimeout: 0, fetch(request) {
  const { pathname, search } = new URL(request.url);
  if (status || pathname === "/failed") return new Response("<h1>Bad gateway</h1>", { status: 502, headers: { "content-type": "text/html" } });
  return fetch(guri.url + pathname + search, { method: request.method, headers: { ...Object.fromEntries(request.headers), host: new URL(guri.url).host, origin: guri.url }, body: request.method === "GET" ? undefined : request.body, decompress: false });
} });
let proxy = start();
const { cdp, close, errors, has, login, open, opens, value } = createBrowser(guri, [], { url: far });
const AWAY = `guri.localhost:${port} does not answer`;
/** It looks every 3 s. */
const isBack = () => until(() => value(`Boolean(document.querySelector("#left .row"))`), "the page is back", 20_000);
const OFFLINE = "You have no internet connection";

setDefaultTimeout(30_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  await open();
  await login();
  await value("navigator.serviceWorker.ready.then(() => true)");
}, 60_000);
afterAll(async () => {
  await close();
  await proxy.stop(true);
  guri.close();
});

test("opened while guri is down it says so, and opens by itself at the same place, with the session", async () => {
  await value(`location.hash = "#/channels/sales"`);
  await opens("#sales");
  await proxy.stop(true);
  await cdp("Page.reload");
  await has("h1", AWAY);
  await has("button", "Retry");
  expect(await value("location.hash")).toBe("#/channels/sales");
  proxy = start();
  await isBack();
  await opens("#sales");
});

test("a proxy without a gateway is the same, and the pages of a plugin say what they say", async () => {
  status = 502;
  await cdp("Page.reload");
  await has("h1", AWAY);
  status = undefined;
  await isBack();
  await cdp("Page.navigate", { url: `${far}/failed` });
  await has("h1", "Bad gateway");
  await cdp("Page.navigate", { url: far });
  await isBack();
});

test("closed for its key it says why, also in a browser that had guri, and it is guri again by itself", async () => {
  await proxy.stop(true);
  const closed = openClosed(`127.0.0.1:${port}`);
  await cdp("Page.reload");
  await has("p", "guri is closed: its messages are encrypted");
  await closed.stop(true);
  proxy = start();
  await isBack();
});

test("the browser keeps nothing of guri", async () => {
  expect(await value("caches.keys()")).toEqual([]);
});

test("without internet the open page says it at once, and it goes when it is back", async () => {
  await cdp("Network.enable");
  const network = (offline) => cdp("Network.emulateNetworkConditions", { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await network(true);
  await has(".away", OFFLINE);
  await network(false);
  await until(() => value('document.querySelector(".away").hidden'), "it is back", 20_000);
  expect(errors).toEqual([]);
});
