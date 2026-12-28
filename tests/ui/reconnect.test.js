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

const shows = (text) => until(() => value(`Boolean(document.querySelector("#thread")?.textContent.includes(${JSON.stringify(text)}))`), "it is back", 10_000);

/** Closes the gateway, writes while it is away and opens it again. @param {() => void} [between] what else happens while it is away */
async function reopen(text, between, back = shows) {
  await still();
  await value('sessionStorage.removeItem("emptied"), window.old = true');
  guri.close();
  await until(() => value('document.body.textContent.includes("Connecting again")'), "it was seen");
  between?.();
  guri.send(text, { channel: guri.channelId("sales"), author: "emilia" });
  guri.close = serve(guri);
  await back(text);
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
  await until(() => value('document.body.textContent.includes("Connecting again")'), "it was seen");
  guri.create("opened while away", "emilia");
  guri.close = serve(guri);
  await until(() => value('document.body.textContent.includes("opened while away")'), "the view has it", 10_000);
  expect(await value("window.old")).toBe(true);
  await click("#left .channel .open", "sales");
  await opens("#sales");
}, 30_000);

/** The next request of this page for a path that ends like this gets no answer. */
const cutNext = (end) => value(`(() => { const { fetch } = window; window.fetch = (url, ...rest) => { if (!String(url).split("?")[0].endsWith(${JSON.stringify(end)})) return fetch(url, ...rest); window.fetch = fetch; window.cut = true; return Promise.reject(new TypeError("cut")); }; })()`);

test("an empty channel stays when what it has cannot be asked for again", async () => {
  guri.create("quiet", "emilia");
  await click("#left .channel .open", "quiet");
  await opens("#quiet");
  await still();
  await value("window.cut = false");
  await cutNext("/messages");
  await value("window.old = true");
  guri.close();
  await until(() => value('document.body.textContent.includes("Connecting again")'), "it was seen");
  for (let i = 0; i < 1_010; i++) guri.dispatch({ channel: guri.channelId("sales"), author: "emilia", content: { text: `more ${i}` } });
  guri.close = serve(guri);
  await until(() => value('window.cut && !document.body.textContent.includes("Connecting again")'), "it is back", 10_000);
  await still();
  guri.send("said in the quiet one", { channel: guri.channelId("quiet"), author: "emilia" });
  await until(() => value('document.querySelector("#thread").textContent.includes("said in the quiet one")'), "it is still there");
  await click("#left .channel .open", "sales");
  await opens("#sales");
}, 30_000);

test("the page is not loaded again when what it has to know gets no answer", async () => {
  await value("window.cut = false");
  await cutNext("/");
  await reopen("while nothing could be known");
  await until(() => value("window.cut"), "it looked");
  await Bun.sleep(300);
  expect(await value("window.old")).toBe(true);
}, 30_000);

test("after the database was restored, what is written then arrives", async () => {
  const [{ id }] = guri.sql("SELECT min(id) AS id FROM messages WHERE channel = $channel", { channel: guri.channelId("sales") });
  await reopen("written in the restored one", () => guri.sql("DELETE FROM messages WHERE id > $id", { id }), async (text) => {
    await until(() => value('!window.old && Boolean(document.querySelector("#left .channel"))'), "it started over", 10_000);
    await click("#left .channel .open", "sales");
    await shows(text);
  });
}, 30_000);

test("with another code of the page it is loaded again, also when it looked and got no answer, and never shows the empty conversation", async () => {
  await reopen("after the new code");
  await value("window.old = true");
  guri.close();
  await until(() => value('document.body.textContent.includes("Connecting again")'), "it was seen");
  await cutNext("/");
  utimesSync(join(ROOT, "src", "client.js"), new Date(), new Date());
  await Bun.sleep(1_500); // the server of the page opens again when its code changes, and a page that it is loading then would lose a file
  guri.close = serve(guri);
  await until(() => value('!window.old && Boolean(document.querySelector("#thread")?.textContent.includes("after the new code"))'), "it was loaded again", 10_000);
  expect(await value('sessionStorage.getItem("emptied")')).toBe(null);
  expect(errors).toEqual([]);
}, 30_000);
