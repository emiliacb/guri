/** Choosing where what a person asks for runs, next to where they write, in the page, on a phone and in the terminal. What runs is in tests/unit/hosts.test.js. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addPlugin, createData, createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const dir = createData();
addPlugin(dir, "far", 'export const run = () => ({ output: "from far", errors: "", code: 0 }); export const place = () => ({ text: "far", commands: "far away" });', {
  "host/far/run": { function: "run", title: "Far server", help: "run it far", when: "far" }, "host/far/place": { function: "place", help: "how far is", when: "far" },
  "host/shut/run": { function: "run", title: "Shut server", help: "without a key", when: "far", key: { name: "shut-key", title: "key of shut" } }, "host/shut/place": { function: "place", help: "where it is", when: "far" },
});
const guri = createGateway(dir);
const terminal = createTerminal(guri);
const browser = createBrowser(guri);
const { cdp, click, errors, has, login, open, opens, press, value, write } = browser;

function setFar(far) {
  guri.saveConfig(guri.config = { ...guri.config, far });
  guri.readPaths();
  guri.onChange();
}
const last = () => guri.find("m.author = 'emilia' AND m.content ->> '$.text' IS NOT NULL").at(-1).content;
const wrote = (text, host) => until(() => last().text === text && last().host === host, () => `${text} in ${host}, and not ${JSON.stringify(last())}`);
async function shot(name) {
  if (!process.env.SHOTS) return;
  await browser.still();
  await Bun.write(`${process.env.SHOTS}/${name}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
}
const shotOfTerminal = async (name) => { if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/${name}.txt`, terminal.seen()); };

beforeAll(async () => {
  guri.create("sales", "emilia");
  await open();
  await login();
  await write("#terminal");
  await opens("#terminal");
}, 60_000);
afterAll(async () => {
  terminal.screen?.kill();
  await browser.close();
  guri.close();
});

test("with only one place there is nothing to choose, and with more it is next to where they write", async () => {
  const seen = () => value('document.querySelector("#tools .place").checkVisibility()');
  expect(await seen()).toBe(false);
  await shot("web-one");
  setFar({});
  await has("#tools .place", "Far server");
  await shot("web-closed");
  await click("#tools .place");
  await has(".menu .item", "Gateway computer");
  await shot("web-open");
  await click(".menu .item", "Gateway computer");
  await has("#tools .place", "Gateway computer");
  expect(await value("document.activeElement.id")).toBe("field");
  await write("one");
  await wrote("one", "here");
  await write("#sales");
  await opens("#sales");
  await has("#tools .place", "Far server"); // each channel has its own
  await write("#terminal");
  await opens("#terminal");
}, 30_000);

test("the keys choose it too, and one that cannot be used says why", async () => {
  await click("#tools .place");
  await has(".menu .item", "cannot be used now");
  await press("ArrowDown");
  await press("ArrowDown");
  await press("ArrowUp");
  await press("Escape");
  await click("#tools .place");
  await click(".menu .item", "Shut server");
  await until(() => value('document.body.innerText.includes("Shut server cannot be used now: the key of shut is missing")'), "why");
  await has("#tools .place", "Gateway computer");
  await shot("web-missing");
  expect(errors).toEqual([]);
}, 30_000);

test("on a phone", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await has("#tools .place", "Gateway computer");
  expect(await value('document.querySelector("#tools .place").getBoundingClientRect().height')).toBeGreaterThanOrEqual(40);
  await shot("phone-closed");
  await click("#tools .place");
  await has(".menu .item", "Far server");
  await shot("phone-open");
  await click(".menu .item", "Far server");
  await has("#tools .place", "Far server");
  expect(await value("document.documentElement.scrollWidth")).toBe(390);
}, 30_000);

test("the terminal has it over where they write, for the mouse and for the keys", async () => {
  const { click: clickOn, press: type, sees, seen } = terminal;
  await terminal.open();
  await type("#terminal\r");
  await sees("Far server ▾");
  await shotOfTerminal("terminal-closed");
  await clickOn("Far server ▾");
  await sees("Gateway computer");
  await shotOfTerminal("terminal-open");
  await clickOn("Gateway computer");
  await sees("Gateway computer ▾");
  await type("two\r");
  await wrote("two", "here");
  await type("\x0f");
  await sees("Run it in");
  await shotOfTerminal("terminal-keys");
  await type("\x1b");
  setFar(undefined);
  await until(() => !seen().includes("▾"), "nothing to choose");
}, 60_000);
