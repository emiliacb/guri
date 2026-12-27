/** What a conversation shows while the gateway opens again. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { utimesSync } from "node:fs";
import { join } from "node:path";
import { serve } from "../../src/server.js";
import { createBrowser } from "../browser.js";
import { ROOT, createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, login, open, opens, still, value } = createBrowser(guri);
/** Keeps in the tab, over a reload, what the empty conversation said each time that it came to the screen. */
const WATCH = `new MutationObserver(() => {
  const empty = document.querySelector("#thread .empty");
  if (empty?.checkVisibility()) sessionStorage.setItem("emptied", empty.textContent);
}).observe(document, { subtree: true, childList: true, attributes: true });`;

beforeAll(async () => {
  guri.create("sales", "emilia");
  for (const text of ["the plan is ready", "and it is good"]) guri.send(text, { channel: guri.channelId("sales"), author: "emilia" });
  await open();
  await cdp("Page.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: WATCH });
  await login();
  await click("#left .channel .open", "sales");
  await opens("#sales");
}, 30_000);
afterAll(close);

/** Closes the gateway, writes while it is away and opens it again. @param {() => void} [between] what else happens while it is away */
async function reopen(text, between) {
  await still();
  await value('sessionStorage.removeItem("emptied"), window.old = true');
  guri.close();
  await until(() => value('document.body.textContent.includes("the gateway stopped")'), "it was seen");
  guri.send(text, { channel: guri.channelId("sales"), author: "emilia" });
  between?.();
  guri.close = serve(guri);
  await until(() => value(`Boolean(document.querySelector("#thread")?.textContent.includes(${JSON.stringify(text)}))`), "it is back", 10_000);
}

test("it goes on showing what it had, and the page stays", async () => {
  await reopen("written while it was away");
  expect(await value('[window.old, sessionStorage.getItem("emptied"), document.querySelector("#thread").textContent.includes("the plan is ready")]')).toEqual([true, null, true]);
}, 30_000);

test("after missing more than it can be told, it still shows it", async () => {
  await reopen("the last of many", () => {
    for (let i = 0; i < 1_010; i++) guri.dispatch({ channel: guri.channelId("sales"), author: "emilia", content: { text: `while away ${i}` } });
    guri.send("the last of many", { channel: guri.channelId("sales"), author: "emilia" });
  });
  expect(await value('[window.old, sessionStorage.getItem("emptied"), document.querySelector("#thread").textContent.includes("the last of many")]')).toEqual([true, null, true]);
}, 30_000);

test("what a view shows is asked for again, without loading the page", async () => {
  await click("#left .view-link", "Board");
  await still();
  await value("window.old = true");
  guri.close();
  await until(() => value('document.body.textContent.includes("the gateway stopped")'), "it was seen");
  guri.create("opened while away", "emilia");
  guri.close = serve(guri);
  await until(() => value('document.body.textContent.includes("opened while away")'), "the view has it", 10_000);
  expect(await value("window.old")).toBe(true);
  await click("#left .channel .open", "sales");
  await opens("#sales");
}, 30_000);

test("with another code of the page it is loaded again, and never shows the empty conversation", async () => {
  await reopen("after the new code");
  await value("window.old = true");
  guri.close();
  await until(() => value('document.body.textContent.includes("the gateway stopped")'), "it was seen");
  utimesSync(join(ROOT, "plugins", "wui", "page.js"), new Date(), new Date());
  guri.close = serve(guri);
  await until(() => value('!window.old && Boolean(document.querySelector("#thread")?.textContent.includes("after the new code"))'), "it was loaded again", 10_000);
  expect(await value('sessionStorage.getItem("emptied")')).toBe(null);
  expect(errors).toEqual([]);
}, 30_000);
