/** The other guris of a person, in the page. Each one is another origin. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { PORT, createBrowser } from "../browser.js";
import { createData, createGateway, until } from "../setup.js";

const [guri, other] = [createGateway(), createGateway(createData())];
const heard = []; // what the other one gets from the pages
const door = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(request) {
  const url = new URL(request.url);
  heard.push({ path: url.pathname + url.search, authorization: request.headers.get("authorization") });
  const { headers, body, status } = await fetch(other.url + url.pathname, { method: request.method, body: request.method === "GET" ? undefined : await request.text() });
  return new Response(body, { status, headers });
} });
const address = `http://127.0.0.1:${door.port}`;
const { cdp, click, close, errors, has, login, open, value, write } = createBrowser(guri);

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  await open();
  await login();
}, 30_000);
afterAll(async () => {
  await close();
  door.stop(true);
  guri.close();
  other.close();
});

test("with one there is no column, and the menu of the person adds another", async () => {
  expect(await value('document.querySelector("#workspaces").checkVisibility()')).toBe(false);
  await click(".me");
  await click(".menu .item", "Add a workspace");
  await has("ui-dialog-content input");
  await write("http://guri.example.com");
  await has(".problem", "https");
  await value('document.querySelector("ui-dialog-content input").value = ""');
  await write(address);
  await has("#workspaces .square");
  expect(await value('[...document.querySelectorAll("#workspaces a")].map((one) => [one.href, one.getAttribute("aria-current")])')).toEqual([[`http://127.0.0.1:${PORT}/`, "page"], [`${address}/`, null]]);
});

test("a square opens the other one, which gets no session and cannot read what the first one keeps", async () => {
  await value('dispatchEvent(new Event("pagehide"))'); // when the page keeps its session
  const token = await value('JSON.parse(sessionStorage.getItem("guri")).token');
  expect(token).toMatch(/\S{20}/);
  await value('localStorage.setItem("probe", "of the first one")');
  await click("#workspaces a:not([aria-current])");
  await until(() => value(`location.origin === "${address}" && Boolean(document.querySelector("#door input"))`), "the door of the other one");
  expect(await value('[localStorage.getItem("probe"), localStorage.getItem("guri workspaces"), sessionStorage.getItem("guri")]')).toEqual([null, null, null]);
  expect(heard.length).toBeGreaterThan(0);
  expect(heard.filter(({ authorization }) => authorization)).toEqual([]);
  expect(JSON.stringify(heard)).not.toContain(token);
  await cdp("Page.navigate", { url: `http://127.0.0.1:${PORT}` });
  await has("#left .row", "sales"); // its session is still there
  expect(errors).toEqual([]);
});
