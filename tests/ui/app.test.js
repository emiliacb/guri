/** The page installed as an app, in a window without the bar of the browser. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { URL, createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, isHome, login, open, value } = createBrowser(guri, [`--app=${URL}`]);
const kept = 'localStorage.getItem("guri")';
const LOADS_MS = 15_000;
const isDoor = () => value('Boolean(document.querySelector("#door input[type=password]"))');

/** Closes the app and opens it again: a new window has nothing in sessionStorage. */
async function openAgain() {
  await cdp("Page.navigate", { url: `${URL}/ui.js` });
  await until(() => value('location.pathname === "/ui.js"'), "the page is closed");
  await value("sessionStorage.clear()");
  await cdp("Page.navigate", { url: URL });
}

setDefaultTimeout(60_000);
beforeAll(async () => {
  await open();
  await login();
});
afterAll(async () => {
  await close();
  guri.close();
});

test("a browser finds nothing that stops it from installing the page", async () => {
  expect((await cdp("Page.getInstallabilityErrors")).installabilityErrors).toEqual([]);
});

test("the app opens again with its session and what was written, until the person logs out", async () => {
  await value('document.querySelector("#field").focus()');
  await cdp("Input.insertText", { text: "half a message" });
  await openAgain();
  await until(isHome, "the chat", LOADS_MS);
  expect(await value('document.querySelector("#field").value')).toBe("half a message");
  await click(".me");
  await click(".menu .item", "Log out");
  await until(isDoor, "the login", LOADS_MS);
  await openAgain();
  await until(isDoor, "the login", LOADS_MS);
  expect(await value(kept)).toBe(null);
  expect(errors).toEqual([]);
});

test("an app whose session was closed keeps nothing of it", async () => {
  await login();
  await value('dispatchEvent(new Event("pagehide"))');
  expect(JSON.parse(await value(kept)).token).toMatch(/\S{20}/);
  await cdp("Page.navigate", { url: `${URL}/ui.js` });
  await until(() => value('location.pathname === "/ui.js"'), "the page is closed");
  guri.sql("DELETE FROM sessions");
  await openAgain();
  await until(isDoor, "the login", LOADS_MS);
  expect(await value(kept)).toBe(null);
});

test("a tab keeps its session only while it is open", async () => {
  const tab = createBrowser(guri, [], { url: URL });
  try {
    await tab.open();
    await tab.login();
    await tab.value('dispatchEvent(new Event("pagehide"))');
    expect(await tab.value(`[${kept}, Boolean(JSON.parse(sessionStorage.getItem("guri")).token)]`)).toEqual([null, true]);
  } finally {
    await tab.close();
  }
});
