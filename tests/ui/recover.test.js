/** The owner takes away from the browser what broke the page, with a plugin next to it that breaks all that one can. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBrowser } from "../browser.js";
import { PASSWORD, ROOT, addWorst, createGateway, until } from "../setup.js";

const guri = createGateway();
const page = createBrowser(guri, [], { url: guri.url });
const { cdp, click, errors, has, still, value, write } = page;
const folder = (name) => join(guri.dir, "plugins", name);
/** The bar is in a shadow tree, where the styles of the page do not reach. */
const BAR = '[...document.documentElement.children].at(-1).shadowRoot?.querySelector("[role=status]")';
const says = (text, ms = 20_000) => until(async () => (await value(`${BAR}?.textContent`))?.startsWith(text), () => `the bar says ${text}`, ms);
const there = () => until(() => value('Boolean(globalThis.settled && document.querySelector("#door input[type=password]"))'), "the login", 20_000);

async function shot(name) {
  if (!process.env.SHOTS) return;
  for (const [size, width, height, mobile] of [["wide", 1300, 760, false], ["phone", 390, 760, true]]) {
    await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
    await Bun.sleep(400);
    await Bun.write(`${process.env.SHOTS}/recover-${name}-${size}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
  }
  await cdp("Emulation.clearDeviceMetricsOverride");
}

setDefaultTimeout(120_000);
beforeAll(page.open);
afterAll(async () => {
  await page.close();
  await guri.close();
});

for (const [broken, file, code] of [["with an error", "page.js", "const = ;"], ["empty", "page.html", ""]]) {
  test(`a copy of the page that is ${broken} is turned off from /safe`, async () => {
    cpSync(join(ROOT, "plugins", "wui"), folder("wui"), { recursive: true });
    writeFileSync(join(folder("wui"), file), code);
    addWorst(guri);
    expect(guri.plugins.without).toEqual({});
    await cdp("Page.navigate", { url: guri.url });
    await says("Something in this page does not work.");
    await shot(`bar-${file}`);
    await value("sessionStorage.clear()"); // here, because the usual page writes its session when it closes
    await value(`${BAR}.querySelector("a").click()`);
    await there();
    await says("Safe mode: this is the page that comes with guri.");
    await shot(`login-${file}`);
    await value('document.querySelector("#door input").focus()');
    await cdp("Input.insertText", { text: "emilia" });
    await value('document.querySelector("#door input[type=password]").focus()');
    await write(PASSWORD);
    await until(() => value('Boolean(document.querySelector(\'#page [aria-label="Browser"]\'))'), "the plugins", 20_000);
    await still();
    await shot(`plugins-${file}`);
    await click('#page [aria-label="Browser"]');
    await has(".dialog", "comes with guri is used again");
    await click(".dialog button", "Turn it off");
    await until(() => !existsSync(folder("wui")), "the copy went", 20_000);
    await until(() => value('!document.querySelector(\'#page [aria-label="Options of Browser"]\')'), "the included one is in the list, where the others stay", 20_000);
    await click('#page [aria-label="Options of worst"]');
    await click("#page .setting button", "Take it away");
    await click(".dialog button", "Take it away");
    await until(() => !existsSync(folder("worst")), "the plugin went", 20_000);
    await value(`${BAR}.querySelector("a").click()`);
    await until(() => value('Boolean(globalThis.settled) && !document.querySelector("[data-safe]")'), "it left", 20_000);
    await until(() => value('[...document.querySelectorAll("#chat, #page")].some((one) => one.checkVisibility())'), "the usual page", 20_000);
    await shot(`usual-${file}`);
    expect(errors.splice(0).filter((one) => !one.includes("SyntaxError"))).toEqual([]);
  });
}

test("a worker of a copy takes neither the page nor /safe, and the one from before leaves /safe alone", async () => {
  const kept = 'navigator.serviceWorker.getRegistrations().then((all) => all.map(({ scope, active }) => new URL(scope).pathname + (active ? " active" : "")).join())';
  await cdp("Page.navigate", { url: `${guri.url}/safe?off` });
  await until(async () => await value(kept) === "/ active", () => "the worker that comes with guri is there", 20_000);
  cpSync(join(ROOT, "plugins", "wui"), folder("wui"), { recursive: true });
  writeFileSync(join(folder("wui"), "worker.js"), 'addEventListener("install", () => skipWaiting()); addEventListener("activate", (event) => event.waitUntil(clients.claim())); addEventListener("fetch", (event) => event.respondWith(new Response("taken")));');
  guri.readPaths();
  expect(await value("fetch('/plugins/wui/worker.js').then((response) => response.text())")).toContain("taken"); // the copy is the one that is served
  const take = (scope) => value(`navigator.serviceWorker.register("/plugins/wui/worker.js"${scope}).then(() => "taken", ({ name }) => name)`);
  expect([await take(', { scope: "/" }'), await take(', { scope: "/safe" }'), await take("")]).not.toContain("taken");
  await value("navigator.serviceWorker.getRegistration('/').then((one) => one.update()).then(() => '', () => '')");
  expect(await value(kept)).toBe("/ active");
  await cdp("Page.navigate", { url: `${guri.url}/safe` });
  await says("Safe mode: this is the page that comes with guri.");
});
