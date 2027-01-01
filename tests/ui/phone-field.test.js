/** The field on a phone while its keyboard is open. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, close, errors, gone, has, login, open, opens, still, value } = createBrowser(guri);
const size = (width, height) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: true });
const boxOf = (selector) => value(`(({ top, bottom }) => ({ top, bottom }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`);

async function tap(selector, text = "") {
  await has(selector, text);
  await still();
  const at = await value(`(() => { const { x, y, width, height } = [...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.checkVisibility() && one.textContent.includes(${JSON.stringify(text)})).getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`);
  await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
  await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

setDefaultTimeout(20_000);
beforeAll(async () => {
  for (const name of ["sales", "other"]) guri.create(name, "emilia");
  await open();
  await login();
  await value('location.hash = "#/channels/sales"');
  await opens("#sales");
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await size(390, 760);
  await gone("#left");
}, 30_000);
afterAll(close);

test("over the keyboard, a selected text has the formats, and the + waits for the keyboard to close", async () => {
  await tap("#field");
  await cdp("Input.insertText", { text: "some words" });
  await size(390, 420);
  await value('document.querySelector("#field").setSelectionRange(0, 10)');
  await has("#where .phone-bar button");
  expect((await boxOf(".phone-bar")).bottom).toBeLessThanOrEqual(420);
  await value('document.querySelector("#field").setSelectionRange(10, 10)');
  await gone(".phone-bar");
  await tap('#box [aria-label="Add"]');
  await until(() => value('document.activeElement.id !== "field"'), "the keyboard closes");
  await size(390, 760);
  await has(".menu .item", "Stickers");
  await still();
  expect((await boxOf('#box [aria-label="Add"]')).top - (await boxOf(".menu")).bottom).toBeLessThanOrEqual(12);
  await tap(".menu .item", "Images");
  await until(() => value('document.activeElement.id === "field"'), "the field has the focus again");
  await value('{ const field = document.querySelector("#field"); field.value = ""; field.dispatchEvent(new Event("input", { bubbles: true })); field.blur(); }');
  expect(errors).toEqual([]);
});

test("the keyboard closes when one goes to another place, and does not come back by itself", async () => {
  const hasKeys = () => value('document.activeElement.id === "field"');
  await tap("#field");
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "h", code: "KeyH", text: "h", windowsVirtualKeyCode: 72 }); // as the keyboard of a phone
  await until(hasKeys, "the field has the keys");
  await value("document.activeElement.blur()"); // it was hidden with its own button
  guri.send("one more", { channel: guri.channelId("sales"), author: "emilia" });
  await has("#thread", "one more");
  await value("location.hash = '#/settings'");
  await has("#page .sections .open");
  await value("history.back()");
  await gone("#page");
  expect(await hasKeys()).toBe(false);
  await tap("#field");
  await until(hasKeys, "the field has the keys");
  await tap('#header [aria-label="Show the left sidebar"]');
  await until(async () => !await hasKeys(), "the sidebar is seen whole");
  await tap("#left .channel .open", "other");
  await opens("#other");
  expect(await hasKeys()).toBe(false);
  await tap("#field");
  await value('location.hash = "#/channels/sales"');
  await opens("#sales");
  expect(await hasKeys()).toBe(false);
  expect(errors).toEqual([]);
});

test("the keyboard opens only for who touches the field, and closes on the way home", async () => {
  const hasKeys = () => value('document.activeElement.id === "field"');
  await value("window.isOld = true");
  await cdp("Page.reload");
  await until(() => value("!window.isOld && document.readyState === 'complete'").catch(() => false), "the page is new");
  await opens("#sales");
  await still();
  expect(await hasKeys()).toBe(false);
  await tap("#field");
  await until(hasKeys, "the field has the keys");
  await tap('#header [aria-label="Show the left sidebar"]');
  await tap("#left .start");
  await has("#chat.home #box");
  await until(async () => !await hasKeys(), "the field does not have them");
  expect(errors).toEqual([]);
});
