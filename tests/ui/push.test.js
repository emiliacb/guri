/** The notices of the web with guri open and closed, with its real worker. The push service is false, and so is what the browser gives for it, so nothing goes out. */
import { afterAll, beforeAll, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { URL as HERE, connect, createBrowser, startChrome } from "../browser.js";
import { createReader } from "../push.js";
import { createGateway, until } from "../setup.js";

const TOLD_MS = 25_000; // it waits 10 s after the page closes
const SERVICE = "https://fcm.googleapis.com/fcm/send/";
const reader = createReader();
const guri = createGateway();
const sent = []; // what arrived to the service, read as the browser does
let answer = 201;
const { fetch } = globalThis;
globalThis.fetch = Object.assign(async (url, options) => {
  if (!String(url).startsWith(SERVICE)) return fetch(url, options);
  sent.push({ to: String(url).slice(SERVICE.length), ...JSON.parse(reader.read(options.body)) });
  return new Response(null, { status: answer });
}, fetch);

/** Instead of what Chrome gives, which asks Google for an address. As there, it is one for the whole browser, and another key needs another one. */
const FALSE_PUSHES = `{
  const read = () => JSON.parse(localStorage.getItem("test.push") ?? "null");
  const asOne = (one) => one && { ...one, toJSON: () => ({ endpoint: one.endpoint, expirationTime: null, keys: ${JSON.stringify(reader.keys)} }), unsubscribe: async () => { localStorage.removeItem("test.push"); return true; } };
  PushManager.prototype.getSubscription = async () => asOne(read());
  PushManager.prototype.subscribe = async ({ applicationServerKey: key }) => {
    if (Notification.permission !== "granted") throw new Error("nobody allowed it");
    if (read() && read().key !== key) throw new DOMException("another key", "InvalidStateError");
    if (!read()) {
      const count = Number(localStorage.getItem("test.count") ?? 0) + 1;
      localStorage.setItem("test.count", count);
      localStorage.setItem("test.push", JSON.stringify({ key, endpoint: ${JSON.stringify(SERVICE)} + count }));
    }
    return asOne(read());
  };
  Notification.requestPermission = async () => {
    window.asked = true;
    while (Notification.permission !== "granted") await new Promise((done) => setTimeout(done, 20));
    return "granted";
  };
}`;

let chrome;
let whole; // the connection to Chrome: what it allows ends when it closes
let page;
let worker;
let registrationId;
let browser;
const write = (text, path = "sales") => guri.send(text, { channel: path, author: "ana" });
const value = (expression) => browser.value(expression);
const shown = () => value("navigator.serviceWorker.ready.then((tray) => tray.getNotifications()).then((all) => all.map(({ title, body }) => [title, body]))");
const inBrowser = () => value('JSON.parse(localStorage.getItem("test.push") ?? "null")?.endpoint.split("/").at(-1) ?? null');
const pushes = () => guri.sql("SELECT agent, push FROM sessions WHERE push IS NOT NULL").map(({ agent, push }) => `${agent} ${JSON.parse(push).to.endpoint.split("/").at(-1)}`);
const isDoor = () => value('Boolean(document.querySelector("#door input[type=password]"))');
const option = "Notify me when guri is closed";

async function isOn() {
  await browser.click(".me");
  await browser.has(".menu .item", option);
  const is = await value(`[...document.querySelectorAll(".menu [role=menuitemcheckbox]")].find((one) => one.innerText.includes("${option}")).ariaChecked === "true"`);
  await browser.press("Escape");
  await until(() => value('!document.querySelector("ui-menu")'), "no menu");
  return is;
}
async function press() {
  await browser.click(".me");
  await browser.click(".menu .item", option);
}
/** The tab closes. @returns {Promise<string>} what it kept, to have it again */
async function leave() {
  await browser.cdp("Page.navigate", { url: `${HERE}/ui.js` });
  await until(() => value('location.pathname === "/ui.js"'), "the page is closed");
  return value('((kept) => { sessionStorage.clear(); return kept; })(sessionStorage.getItem("guri"))');
}
/** A new tab, or one that was there with what it kept. */
async function openTab({ name, kept, at = "" }) {
  if (kept) await value(`sessionStorage.setItem("guri", ${JSON.stringify(kept)})`);
  await browser.cdp("Page.navigate", { url: `${HERE}/${at}` });
  if (kept) return until(browser.isHome, "the chat", 15_000);
  await until(isDoor, "the login", 15_000);
  await browser.login(name);
}
async function logOut() {
  await browser.click(".me");
  await browser.click(".menu .item", "Log out");
  await until(isDoor, "the login", 15_000);
}
/** What the browser does with what arrives from its service. */
const arrives = ({ to: __, ...notice }) => page.cdp("ServiceWorker.deliverPushMessage", { origin: HERE, registrationId, data: JSON.stringify(notice) });

setDefaultTimeout(90_000);
beforeAll(async () => {
  guri.create("sales", "ana");
  for (const path of ["sales", "terminal"]) guri.join(path, "emilia");
  guri.attention.away.open();
  chrome = await startChrome();
  whole = await connect(chrome.url);
  browser = createBrowser(guri, [], { chrome: chrome.url });
  await browser.open();
  await browser.cdp("Page.addScriptToEvaluateOnNewDocument", { source: FALSE_PUSHES });
  await browser.cdp("Page.reload");
  await until(isDoor, "the login", 15_000);
  await browser.login();
  await value("navigator.serviceWorker.ready.then(() => true)");
  const targets = () => globalThis.fetch(`http://${new URL(chrome.url).host}/json`).then((response) => response.json());
  const debuggerOf = async (type) => (await targets()).find((one) => one.type === type && one.url.startsWith(HERE))?.webSocketDebuggerUrl;
  page = await connect(await debuggerOf("page"), (method, { registrations }) => { if (method === "ServiceWorker.workerRegistrationUpdated") registrationId = registrations.find(({ scopeURL }) => scopeURL.startsWith(HERE))?.registrationId ?? registrationId; });
  await page.cdp("ServiceWorker.enable");
  await until(() => registrationId, "the worker");
  worker = async (expression) => {
    const { cdp, close } = await connect(await until(() => debuggerOf("service_worker"), "the worker runs"));
    const { result } = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    close();
    return result.value;
  };
});
beforeEach(() => {
  sent.length = 0;
  answer = 201;
});
afterAll(async () => {
  globalThis.fetch = fetch;
  await browser.close();
  await chrome.close();
  guri.close();
});

test("nobody is asked for permission before they press, and then this browser is told", async () => {
  expect([await value("Boolean(window.asked)"), await isOn(), pushes()]).toEqual([false, false, []]);
  await press();
  await until(() => value("window.asked"), "it asks");
  expect(pushes()).toEqual([]);
  await whole.cdp("Browser.grantPermissions", { permissions: ["notifications"], browserContextId: browser.context });
  await until(() => pushes().length, "it is saved");
  expect([pushes(), await inBrowser(), await isOn()]).toEqual([["emilia 1"], "1", true]);
});

test("what the page shows is not told again by the gateway, and it goes on being told", async () => {
  const { id } = write("@emilia with the page open");
  await until(async () => (await shown()).length, "it is shown");
  expect(await shown()).toEqual([["ana named you in #sales", "@Emilia with the page open"]]);
  await until(() => JSON.parse(guri.sql("SELECT push FROM sessions WHERE push IS NOT NULL")[0].push).told === id, "the gateway knows it");
  expect(await isOn()).toBe(true);
  await leave();
  await Bun.sleep(11_000);
  expect(sent).toEqual([]);
});

test("with guri closed it is shown, without what they said, and a click opens the conversation", async () => {
  write("@emilia the SECRET");
  const notice = await until(() => sent[0], "it is told", TOLD_MS);
  expect(notice).toMatchObject({ to: "1", title: "ana named you in #sales", data: { address: "channels/sales" } });
  expect(JSON.stringify(notice)).not.toContain("SECRET");
  await arrives(notice);
  await until(async () => (await shown()).some(([title, body]) => title === notice.title && !body), "it takes the place of the one of the page");
  expect(await shown()).toHaveLength(1);
  const click = (more) => worker(`registration.getNotifications().then(([notification]) => { ${more}; const event = new NotificationEvent("notificationclick", { notification }); let work; event.waitUntil = (one) => { work = one; }; dispatchEvent(event); return Promise.resolve(work).then(() => globalThis.opened, () => globalThis.opened); })`);
  expect(await click("clients.openWindow = async (url) => { globalThis.opened = url; }")).toBe("/#/channels/sales");
  await until(async () => !(await shown()).length, "it is closed");

  await openTab({ name: "emilia" });
  await value("window.isSame = true");
  await arrives(notice);
  await until(async () => (await shown()).length, "it is shown again");
  await click("");
  await browser.opens("#sales");
  expect(await value("window.isSame")).toBe(true); // it was not loaded again
});

test("the same person in a new tab goes on being told, once, and Log out in the other one ends it for the browser", async () => {
  expect([pushes(), await isOn()]).toEqual([["emilia 1"], true]); // of the one that they opened in the test before
  const first = await leave();
  await openTab({ name: "emilia" });
  await until(async () => await isOn(), "the mark");
  expect(pushes()).toEqual(["emilia 1"]);
  await leave();
  write("@emilia for the two");
  await until(() => sent.length, "it is told", TOLD_MS);
  await Bun.sleep(500);
  expect(sent).toHaveLength(1);
  await arrives(sent[0]);

  await openTab({ kept: first });
  await until(async () => (await shown()).length, "it is still there");
  await logOut();
  expect([await inBrowser(), await shown()]).toEqual([null, []]);
});

test("whoever logs in after is not told of the one before, nor is that one told there", async () => {
  await browser.login("emilia");
  await press();
  await until(() => pushes().some((one) => one === "emilia 2"), "it is saved");
  await leave();
  write("@emilia before ana came");
  const notice = await until(() => sent[0], "it is told", TOLD_MS);
  await arrives(notice);
  await openTab({ name: "ana" });
  await until(async () => await inBrowser() === null, "the browser has nothing");
  expect([pushes().filter((one) => one.endsWith("2")), await isOn(), await shown()]).toEqual([[], false, []]);
  await logOut();
});

/** Another tab that is open at the same time, with a session that it kept. */
async function openBeside(kept) {
  const { targetId } = await whole.cdp("Target.createTarget", { url: "about:blank", browserContextId: browser.context, newWindow: true });
  const { cdp, close } = await connect(`ws://${new URL(chrome.url).host}/devtools/page/${targetId}`);
  const has = async (expression) => (await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
  const isIn = () => until(() => has('Boolean(document.querySelector(".home"))'), "the chat of the other tab", 15_000);
  await cdp("Page.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `if (!sessionStorage.getItem("guri")) sessionStorage.setItem("guri", ${JSON.stringify(kept)}); ${FALSE_PUSHES}` });
  await cdp("Page.navigate", { url: HERE });
  await isIn();
  return {
    async loadAgain() {
      await cdp("Page.reload");
      await Bun.sleep(300);
      await isIn();
    },
    async end() {
      close();
      await whole.cdp("Target.closeTarget", { targetId });
    },
  };
}

test("an old tab of somebody else that connects or loads again leaves on the one of who is in now", async () => {
  await browser.login("ana");
  await press();
  await until(() => pushes().some((one) => one.startsWith("ana")), "it is saved");
  const [{ id }] = guri.sql("SELECT id FROM sessions WHERE agent = 'ana' AND push IS NOT NULL");
  const old = await openBeside(await leave());
  await openTab({ name: "emilia" });
  await until(async () => await inBrowser() === null, "the one of ana ended");
  await press();
  await until(() => pushes().some((one) => one.startsWith("emilia")), "it is saved");
  const now = [pushes(), await inBrowser()];
  expect(guri.screens("ana").map(({ session }) => session)).toEqual([id]);
  guri.sessions.onClose([id]); // its connection is cut
  await until(() => !guri.screens("ana").length, "it is out");
  await until(() => guri.screens("ana").length, "it is back", 15_000);
  await Bun.sleep(1_000);
  expect([pushes(), await inBrowser()]).toEqual(now);
  await old.loadAgain();
  await Bun.sleep(1_000);
  expect([pushes(), await inBrowser(), await isOn()]).toEqual([...now, true]);
  await old.end();
  await logOut();
});

test("a tab that was open before the press also says what it showed", async () => {
  await browser.login("emilia");
  const kept = await leave();
  const old = await openBeside(kept);
  await openTab({ name: "emilia" });
  await press();
  await until(() => pushes().some((one) => one.startsWith("emilia")), "it is saved");
  await leave();
  const { id } = write("@emilia in the old one");
  await until(() => guri.sql("SELECT push FROM sessions WHERE push IS NOT NULL").some(({ push }) => JSON.parse(push).told === id), "the gateway knows it");
  await old.end();
  await openTab({ name: "emilia" });
  await logOut();
});

test("with another key of the gateway it goes on in a new tab, with another address", async () => {
  guri.sql("UPDATE sessions SET push = NULL");
  await browser.login("emilia");
  await press();
  await until(() => pushes().length, "it is saved");
  const [before] = pushes();
  await leave();
  rmSync(join(guri.dir, "push.json"));
  await openTab({ name: "emilia" });
  await until(() => pushes().length === 1 && pushes()[0] !== before, "another one");
  expect([pushes(), await isOn()]).toEqual([[`emilia ${await inBrowser()}`], true]);
});

test("one that the service forgot ends, and taking the mark off ends it too", async () => {
  await press();
  await until(async () => !pushes().length && await inBrowser() === null, "it is off");
  expect(await isOn()).toBe(false);
  await press();
  await until(() => pushes().length, "it is on");
  await leave();
  answer = 410;
  write("@emilia nobody is there");
  await until(() => sent.length && !pushes().length, "it ends", TOLD_MS);
  expect(browser.errors).toEqual([]);
});
