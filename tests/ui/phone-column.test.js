/** The column of the center on a phone, where there is no room for it and what it opens. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, close, errors, gone, has, login, open, opens, still, value } = createBrowser(guri, ["--disable-frame-rate-limit", "--disable-gpu-vsync"]); // each touch waits for a frame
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
  for (const path of ["sales", "wiki", "wiki/menu"]) guri.create(path, "emilia");
  await open();
  await login();
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await size(390, 760);
  await gone("#left");
}, 30_000);
afterAll(close);

test("the foot of the sidebar says what is open, and goes to the views and to the start", async () => {
  await openSide("left");
  expect(await value('["width", "height"].map((side) => document.querySelector("#left .me .avatar").getBoundingClientRect()[side]).join()')).toBe("48,48"); // as high as the buttons beside it
  await tap(".go-views");
  await has(".sheet h2", "Views");
  await has(".sheet [aria-current]", "Home");
  await has("#left .channel"); // the sidebar stays under it
  await tap(".sheet .item", "Wiki");
  await gone("#left");
  await openSide("left");
  await has(".go-views .name", "Wiki");
  expect(await value('document.querySelectorAll("#left .view-link").length')).toBe(0); // they are only there
  await tap(".go-home");
  await has("#chat.home");
  await gone("#left");
  await openSide("left");
  await has(".go-views .name", "Home");
  await tap("#left .channel .open", "sales");
  await gone("#left");
});

test("a tap on Wiki opens the list of its pages and takes the drawer away, and over a page its button opens it in a sheet", async () => {
  await visit("sales");
  await openSide("left");
  await tap(".go-views");
  await tap(".sheet .item", "Wiki");
  await gone("#left");
  await tap("#header .more"); // a view has the options of its part
  await has(".sheet h2", "Wiki");
  await has(".sheet .item", "Hide");
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await gone(".sheet");
  await tap(".listing .open", "Menu");
  await has(".wiki");
  await tap(".listing-button");
  await has(".sheet .current", "Menu");
  await has(".sheet h2", "Wiki");
  await still();
  const { left, top, right, bottom } = await boxOf(".sheet");
  expect([left, right, bottom, top > 60]).toEqual([0, 390, 760, true]);
  await tap(".sheet .open", "Menu");
  await gone(".sheet");
  await has(".wiki");
  await tap(".listing-button");
  await has(".sheet .current", "Menu");
  await still();
  await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: 80 }] });
  await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await gone(".sheet");
  await has('.listing-button[aria-expanded="false"]');
  await openSide("left");
  await gone("#left .open", "Menu");
});

test("going to the settings with the sheet open does not leave it over them", async () => {
  await tap("#left .hide");
  await gone("#left");
  await tap(".listing-button");
  await has(".sheet .current", "Menu");
  await value("location.hash = '#/settings'");
  await has("#page .sections .open", "Profile");
  await gone(".sheet");
});

test("nothing failed in the page, or was stopped by its security policy", () => expect(errors).toEqual([]));
