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
const { cdp, click, close, errors, has, login, open, still, value, write } = createBrowser(guri);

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
const kept = () => value('JSON.parse(localStorage.getItem("guri workspaces emilia")).map(({ name }) => name)');
/** The menu of the row of one, as the other button of the mouse opens it. */
const optionsOf = async (name) => {
  await has(".menu .item", name);
  await value(`[...document.querySelectorAll(".menu .item")].find((one) => one.textContent.includes(${JSON.stringify(name)})).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`);
};

test("with one there is only how to add another, in the menu of the person", async () => {
  await click(".me");
  await has(".menu .item", "Add a workspace");
  expect((await items()).filter((one) => /workspace|list/.test(one))).toEqual(["Add a workspace"]);
  await click(".menu .item", "Add a workspace");
  await has("ui-dialog-content input");
  await write("http://guri.example.com");
  await has(".problem", "https");
  await value('document.querySelector("ui-dialog-content input").value = ""');
  await value('document.querySelectorAll("ui-dialog-content input")[1].focus()');
  await cdp("Input.insertText", { text: "Office" });
  await value('document.querySelector("ui-dialog-content input").focus()');
  await write(address);
  await until(() => value('!document.querySelector("ui-dialog-content")'), "the dialog closes");
  await click(".me");
  await has(".menu .item", "Office");
  expect((await items()).filter((one) => !/Settings|notifications|Log out/.test(one))).toEqual(["This computer", "Office", "Add a workspace"]);
});

test("the menu of its row moves one, and only the one that is open can be left", async () => {
  await optionsOf("Office");
  await has(".menu .item", "Take out of the list");
  expect(await items()).toEqual(["Move", "Take out of the list"]);
  await click(".menu .item", "Move");
  await click(".menu .item", "Before This computer");
  expect(await kept()).toEqual(["Office", "This computer"]);
  await until(() => value('!document.querySelector(".menu")'), "the menu closes");
});

test("the button that a row has, and a finger that stays on it, open the same menu", async () => {
  await click(".me");
  await click(".menu .item .act");
  await has(".menu .item", "Take out of the list");
  await value('document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))');
  await until(() => value('!document.querySelector(".menu")'), "the menu closes");
  await click(".me");
  await has(".menu .item", "Office");
  await still();
  const at = await value('(({ x, y, height }) => ({ x: x + 60, y: y + height / 2 }))([...document.querySelectorAll(".menu .item")].find((one) => one.textContent.includes("Office")).getBoundingClientRect())');
  await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
  await has(".menu .item", "Take out of the list");
  await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await still();
  expect(await items()).toEqual(["Move", "Take out of the list"]); // to lift the finger chooses nothing
  await value('document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))');
  await until(() => value('!document.querySelector(".menu")'), "the menu closes");
  expect(await value("location.origin")).toBe(`http://127.0.0.1:${PORT}`);
});

test("the menu opens the other one, which gets no session and cannot read what the first one keeps", async () => {
  await value('dispatchEvent(new Event("pagehide"))'); // when the page keeps its session
  const token = await value('JSON.parse(sessionStorage.getItem("guri")).token');
  expect(token).toMatch(/\S{20}/);
  await value('localStorage.setItem("probe", "of the first one")');
  await click(".me");
  await click(".menu .item", "Office");
  await until(() => value(`location.origin === "${address}" && Boolean(document.querySelector("#door input"))`), "the door of the other one");
  expect(await value('[localStorage.getItem("probe"), localStorage.getItem("guri workspaces emilia"), sessionStorage.getItem("guri")]')).toEqual([null, null, null]);
  expect(heard.length).toBeGreaterThan(0);
  expect(heard.filter(({ authorization }) => authorization)).toEqual([]);
  expect(JSON.stringify(heard)).not.toContain(token);
  await cdp("Page.navigate", { url: `http://127.0.0.1:${PORT}` });
  await has("#left .row", "sales"); // its session is still there
});

test("without its gateway the page only says so and offers to retry, and then goes on", async () => {
  await cdp("Network.enable");
  await cdp("Network.setBlockedURLs", { urls: ["*/events*"] });
  await cdp("Page.reload");
  await has("#door h1", "This computer does not answer");
  expect(await value('[...document.querySelectorAll("#door button, #door input")].map((one) => one.textContent)')).toEqual(["Retry"]);
  await cdp("Network.setBlockedURLs", { urls: [] });
  await click("#door button", "Retry");
  await has("#left .row", "sales");
});

test("an answer of a proxy that has no gateway behind does not end the session, or lose what was half written", async () => {
  await value('document.querySelector("#field").focus()');
  await cdp("Input.insertText", { text: "half written" });
  const { identifier } = await cdp("Page.addScriptToEvaluateOnNewDocument", { source: '{ const ask = fetch; globalThis.fetch = (url, how) => String(url).includes("/events") ? Promise.resolve(new Response("<h1>Bad gateway</h1>", { status: 502 })) : ask(url, how); }' });
  await cdp("Page.reload");
  await has("#door h1", "This computer does not answer");
  await cdp("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  await cdp("Page.reload");
  await has("#left .row", "sales");
  expect(await value('document.querySelector("#field").value')).toBe("half written");
  await value('document.querySelector("#field").select()');
  await cdp("Input.insertText", { text: "" });
});

test("two of this computer have their port, while there are two", async () => {
  const before = await value('localStorage.getItem("guri workspaces emilia")');
  await value(`localStorage.setItem("guri workspaces emilia", ${JSON.stringify(before.replace('"Office"', '"This computer"'))})`);
  await click(".me");
  await has(".menu .item", `This computer ${PORT}`);
  await has(".menu .item", `This computer ${door.port}`);
  await value('document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))');
  await until(() => value('!document.querySelector(".menu")'), "the menu closes");
  await value(`localStorage.setItem("guri workspaces emilia", ${JSON.stringify(before)})`);
});

test("another person on this browser does not see the list", async () => {
  expect(await value('Object.keys(localStorage).filter((key) => key.startsWith("guri workspaces"))')).toEqual(["guri workspaces emilia"]);
});

test("leaving this one closes its session and goes to the other", async () => {
  await click(".me");
  await optionsOf("This computer");
  await click(".menu .item", "Leave");
  await click("ui-dialog-content button", "Leave");
  await until(() => value(`location.origin === "${address}"`), "the other one");
  expect(guri.sql("SELECT * FROM sessions")).toEqual([]);
  expect(errors).toEqual([]);
});
