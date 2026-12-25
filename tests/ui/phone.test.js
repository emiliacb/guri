/** The page on a phone, with a finger and with the keyboard over it. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addTasks, createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, close, errors, gone, has, login, open, still, value } = createBrowser(guri);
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
async function openLeft() {
  await tap('#header [aria-label="Show the left sidebar"]');
  await has("#left");
  await until(async () => Math.round((await boxOf("#left")).left) === 0, "the drawer is in its place");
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
    await openLeft();
    await tap(`#left ${from}`);
    await gone("#left");
    await Bun.sleep(300); // it closed a moment after the drawer
    await has(".places .option", "sales");
    await tap("#header h1");
    await gone(".places");
  }
});

test("nothing failed in the page, or was stopped by its security policy", () => expect(errors).toEqual([]));
