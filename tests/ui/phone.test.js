/** The page on a phone, with a finger and with the keyboard over it. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addTasks, createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, close, errors, gone, has, login, open, opens, still, value } = createBrowser(guri);
const tasks = {};
const seen = (selector) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.checkVisibility())`;
const boxOf = (selector) => value(`(({ left, top, right, bottom }) => ({ left, top, right, bottom }))(${seen(selector)}.getBoundingClientRect())`);
const size = (width, height) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: true });

async function tap(selector, text = "") {
  await has(selector, text);
  await still();
  const at = await value(`(() => { const one = [...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.checkVisibility() && one.textContent.includes(${JSON.stringify(text)})); one.scrollIntoView({ block: "nearest" }); const { x, y, width, height } = one.getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`);
  await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
  await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
async function openSide(where) {
  await tap(`#header [aria-label="Show the ${where} sidebar"]`);
  await has(`#${where}`);
  await until(async () => Math.round((await boxOf(`#${where}`))[where]) === (where === "left" ? 0 : 390), "the drawer is in its place");
}
async function visit(name) {
  await openSide("left");
  await tap("#left .channel .open", name);
  await opens(`#${name}`);
  await gone("#left");
}

setDefaultTimeout(20_000);
beforeAll(async () => {
  for (const name of ["sales", ...Array.from({ length: 12 }, (_, i) => `place-${i}`)]) guri.create(name, "emilia");
  addTasks(guri, tasks);
  await open();
  await login();
  await size(390, 760);
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await gone("#left");
}, 30_000);
afterAll(close);

test("the search of the sidebar stays when the drawer leaves", async () => {
  for (const from of [".find", '[aria-label="Go to or create a channel"]']) {
    await openSide("left");
    await tap(`#left ${from}`);
    await gone("#left");
    await Bun.sleep(300); // it closed a moment after the drawer
    await has(".places .option", "sales");
    await tap("#header h1");
    await gone(".places");
  }
});

test("with the keyboard open the lists fit above it, with what is written in sight", async () => {
  await visit("sales");
  await tap("#where .place");
  await has(".places .option", "sales");
  await size(390, 400);
  await until(async () => (await boxOf(".places")).top >= 0 && (await boxOf(".places")).bottom <= 400, "the search is on the screen");
  await tap("#header h1");
  await gone(".places");
  await tap("#field");
  await tap('#tools [aria-label="Name somebody"]');
  await has(".words .option");
  expect((await boxOf(".popup.words")).top).toBeGreaterThanOrEqual(0);
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
  await gone(".popup.words");
  await size(390, 760);
});

test("a question leaves the field on the screen, and its options are read whole", async () => {
  const path = "guri/emilia/prices";
  tasks[path] = { agent: "guri", by: "guri", from: null, state: "needs", step: "", since: Date.now(), result: "", needs: { id: 7, failed: false, text: "Which price goes first?", questions: [
    { text: "Which price do people see first, the one of each month or the one of the whole year?", why: "It changes the order of the page.", many: false, options: [{ title: "Month", note: "What most pages like this one do, because it looks cheaper to who sees it for the first time" }, { title: "Year, with the discount for who pays the whole of it when it begins" }, { title: "Both" }] },
  ] } };
  guri.create(path, "emilia", "guri");
  guri.editChannel(guri.channelId(path), { goal: "the page has the prices" });
  guri.onChange();
  await openSide("right");
  await tap("#right .job .open", "prices");
  await gone("#right");
  await has("#question .option", "Month");
  for (const text of ["small", "b"]) expect(await value(`Math.max(...[...document.querySelectorAll("#question .option ${text}")].map((one) => one.offsetHeight))`)).toBeGreaterThan(30); // more than one line
  await size(390, 400);
  await until(async () => (await boxOf("#box")).bottom <= 400, "the field is on the screen");
  await tap("#question .after button", "Skip");
  await size(390, 760);
});

test("nothing failed in the page, or was stopped by its security policy", () => expect(errors).toEqual([]));
