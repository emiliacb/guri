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

const items = () => value('[...document.querySelectorAll(".menu .item")].filter((one) => one.checkVisibility()).map((one) => one.querySelector("span:not([class])")?.textContent ?? one.textContent)');
const kept = () => value('JSON.parse(localStorage.getItem("guri workspaces")).map(({ name }) => name)');

test("with one there is only how to add another, in the menu of the person", async () => {
  await click(".me");
  await has(".menu .item", "Add a workspace");
  expect((await items()).filter((one) => /workspace|list/.test(one))).toEqual(["Add a workspace"]);
  await click(".menu .item", "Add a workspace");
  await has("ui-dialog-content input");
  await write("http://guri.example.com");
  await has(".problem", "https");
  await value('document.querySelector("ui-dialog-content input").value = ""');
  await write(address);
  await until(() => value('!document.querySelector("ui-dialog-content")'), "the dialog closes");
  await click(".me");
  await has(".menu .item", new URL(address).host);
  expect(await items()).toEqual(expect.arrayContaining([`127.0.0.1:${PORT}`, new URL(address).host, "Move this workspace", "Leave this workspace", "Take out of the list"]));
});

test("the person orders them", async () => {
  await click(".menu .item", "Move this workspace");
  await click(".menu .item", `After ${new URL(address).host}`);
  expect(await kept()).toEqual([new URL(address).host, `127.0.0.1:${PORT}`]);
  await until(() => value('!document.querySelector(".menu")'), "the menu closes");
});

test("the menu opens the other one, which gets no session and cannot read what the first one keeps", async () => {
  await value('dispatchEvent(new Event("pagehide"))'); // when the page keeps its session
  const token = await value('JSON.parse(sessionStorage.getItem("guri")).token');
  expect(token).toMatch(/\S{20}/);
  await value('localStorage.setItem("probe", "of the first one")');
  await click(".me");
  await click(".menu .item", new URL(address).host);
  await until(() => value(`location.origin === "${address}" && Boolean(document.querySelector("#door input"))`), "the door of the other one");
  expect(await value('[localStorage.getItem("probe"), localStorage.getItem("guri workspaces"), sessionStorage.getItem("guri")]')).toEqual([null, null, null]);
  expect(heard.length).toBeGreaterThan(0);
  expect(heard.filter(({ authorization }) => authorization)).toEqual([]);
  expect(JSON.stringify(heard)).not.toContain(token);
  await cdp("Page.navigate", { url: `http://127.0.0.1:${PORT}` });
  await has("#left .row", "sales"); // its session is still there
});

test("leaving this one closes its session and goes to the other", async () => {
  await click(".me");
  await click(".menu .item", "Leave this workspace");
  await click("ui-dialog-content button", "Leave");
  await until(() => value(`location.origin === "${address}"`), "the other one");
  expect(guri.sql("SELECT * FROM sessions")).toEqual([]);
  expect(errors).toEqual([]);
});
