import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addViews, createGateway, until, views } from "../setup.js";

const guri = createGateway();
const { boxOf, cdp, clickOn, close, errors, login, mouse, open: openPage, opens, place, press, shows, still, unfold, value, write } = createBrowser(guri);

beforeAll(async () => {
  for (const path of ["sales", "terminal/trip"]) guri.create(path, "emilia");
  await openPage();
  await login();
}, 30_000);

afterAll(close);

test("the menu of a row does what the keys and the commands do, and gives the keys back", async () => {
  const items = () => value('[...document.querySelectorAll(".menu .item")].filter((one) => one.checkVisibility()).map((one) => one.innerText.trim().replace(/\\s+/g, " ")).join()');
  const chosen = (text) => until(() => value(`document.querySelector(".menu [data-highlighted]")?.innerText.includes("${text}")`), `${text} is chosen`);
  const open = async (text) => {
    const box = await boxOf(text);
    for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, box, "right");
    await until(items, "the menu");
  };
  const closed = () => until(() => value('!document.querySelector("ui-menu") && document.activeElement.id === "field"'), "the menu is closed, and the text has the keys");
  await write("#sales");
  await shows("left", "sales,terminal");
  await open("terminal");
  expect(await items()).toBe("Open,Add to favorites,Notify me of,Task finder On,People and agents,Search inside,New channel inside,Rename ⌃R,Change picture,Leave the channel");
  expect(await value('document.querySelector(".menu .label")')).toBeNull();
  guri.send("hello", { channel: guri.enter("sales", "emilia"), author: "emilia" });
  await Bun.sleep(150);
  expect(await items()).toBe("Open,Add to favorites,Notify me of,Task finder On,People and agents,Search inside,New channel inside,Rename ⌃R,Change picture,Leave the channel");
  for (let i = 0; i < 3; i++) await press("ArrowDown");
  await chosen("Notify me of");
  await press("ArrowRight");
  await until(async () => (await items()).includes("As usual: only what is for me,All messages,"), "the levels");
  await press("ArrowDown");
  await press("Enter", "\r");
  await closed();
  await until(() => guri.attention.levels("emilia", "terminal").alerts === "all", "the level");
  expect(await place()).toContain("#sales");

  await open("terminal");
  await press("End");
  for (let i = 0; i < 2; i++) await press("ArrowUp");
  await press("Enter", "\r");
  await until(() => value('!document.querySelector("ui-menu") && document.activeElement.matches("#left .naming .small") && document.activeElement.value === "terminal"'), "the field with its name");
  expect(await place()).toContain("#sales");
  await press("Escape");
  await closed();

  await write("#sales");
  await mouse("mouseMoved", await boxOf("terminal"), "none");
  const dots = await value('(() => { const { x, y } = [...document.querySelectorAll("#left .extra")].find((one) => one.checkVisibility({ visibilityProperty: true })).getBoundingClientRect(); return { x: x + 5, y: y + 5 }; })()');
  for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, dots);
  await until(items, "the menu of the button");
  await Bun.sleep(200);
  expect(await items()).toStartWith("Open,");
  expect(await place()).toContain("#sales");
  await clickOn(".menu .item", "Notify me of"); // out of the row, whose button is not there anymore
  await Bun.sleep(200);
  expect(await items()).toStartWith("Open,");
  await press("Home");
  await press("Enter", "\r");
  await closed();
  await opens("#terminal");
  await mouse("mouseMoved", { x: 650, y: 300 }, "none");
});

test("Ctrl+O while writing shows the options of the channel on the screen", async () => {
  for (const type of ["rawKeyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key: "o", code: "KeyO", windowsVirtualKeyCode: 79, modifiers: 2 });
  await until(() => value('Boolean(document.querySelector(".menu .item"))'), "the menu");
  await press("Escape");
  await until(() => value('!document.querySelector("ui-menu") && document.activeElement.id === "field"'), "the text has the keys");
});

test("each thing of the menu does what it says", async () => {
  const shown = () => value('[...document.querySelectorAll(".menu .item")].some((one) => one.checkVisibility())');
  const rightClick = async (text) => {
    const box = await boxOf(text);
    for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, box, "right");
  };
  const choose = async (row, text, next = "#field") => {
    await rightClick(row);
    await until(shown, "the menu");
    await Bun.sleep(200); // it is not moving anymore
    const at = await value(`(() => { const { x, y } = [...document.querySelectorAll(".menu .item")].find((one) => one.checkVisibility() && one.innerText.includes("${text}")).getBoundingClientRect(); return { x: x + 12, y: y + 8 }; })()`);
    await mouse("mouseMoved", at, "none");
    for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, at);
    await until(() => value(`!document.querySelector("ui-menu") && document.activeElement.matches("${next}")`), "the menu is closed");
  };
  await choose("terminal", "New channel inside", "#left .naming .small");
  await cdp("Input.insertText", { text: "from the menu" });
  await press("Enter", "\r");
  await opens("#terminal/from the menu");
  await shows("left", "sales,terminal,·from the menu,·trip");
  await write("#sales");
  await opens("#sales");
  await shows("left", "sales,terminal"); // only the way to what is open is unfolded
  await still();
  await mouse("mouseMoved", await boxOf("terminal"), "none"); // the arrow is seen when the mouse is there
  for (const seen of ["sales,terminal,·from the menu,·trip", "sales,terminal"]) {
    await clickOn("#left .channel:hover .turn", "");
    await shows("left", seen);
  }
  await until(() => value('document.activeElement.id === "field"'), "the text has the keys");

  await rightClick("terminal");
  await until(shown, "the menu of one row");
  await Bun.sleep(200);
  await rightClick("sales");
  await Bun.sleep(400);
  expect(await value('document.querySelectorAll("ui-menu").length')).toBe(1);
  expect(await shown()).toBe(true);
  await press("Escape");
  await until(() => value('!document.querySelector("ui-menu") && document.activeElement.id === "field"'), "no menu");
  await mouse("mouseMoved", { x: 650, y: 300 }, "none");
}, 20_000);

test("no option of a menu ends in dots", async () => {
  const titles = () => value('[...document.querySelectorAll(".menu .item")].filter((one) => one.checkVisibility()).map((one) => one.querySelector("span").textContent.trim())');
  const all = [];
  for (const [selector, button] of [["#left .channel", "right"], ["#left .part-top.titled", "right"], ["#left .view-link", "right"], ["#left .me"], ["#header .more"], ["#box .add"]]) {
    await clickOn(selector, "", button);
    await until(async () => (await titles()).length, `the menu of ${selector}`);
    all.push(...await titles());
    await press("Escape");
    await until(() => value('!document.querySelector("ui-menu")'), "no menu");
  }
  expect(all).toEqual(expect.arrayContaining(["Rename", "Images"]));
  expect(all.filter((title) => /(\.\.|…)$/.test(title))).toEqual([]);
});

test("a row of a view has its actions in the menu, and one that asks still asks", async () => {
  await value("window.before = true");
  addViews(guri);
  await until(() => value('!window.before && document.readyState === "complete"'), "the page is loaded again, because there is another plugin");
  await unfold("Notes");
  await until(() => value('[...document.querySelectorAll("#left .channel")].some((one) => one.textContent.startsWith("milk"))'), "the view");
  await value('[...document.querySelectorAll("#left .channel .open")].find((one) => one.textContent.startsWith("milk")).scrollIntoView({ block: "center" })');
  await clickOn("#left .channel .open", "milk", "right");
  await until(() => value('[...document.querySelectorAll(".menu .item")].map((one) => one.innerText.replace(/\\s+/g, " ")).join() === "Taste,Throw away x,Fail 3,Add to favorites"'), "its menu");
  await Bun.sleep(200);
  await clickOn(".menu .item", "Throw away");
  await until(() => value('document.querySelector("ui-dialog")?.innerText.includes("Is it")'), "the question");
  await Bun.sleep(300);
  await clickOn("ui-dialog .button", "Cancel");
  await until(() => value('!document.querySelector("ui-menu")'), "no menu");
  expect(views.done).toEqual([]);
  await guri.call("PUT /sidebars", {}, { person: "emilia" });
  await press("Escape");
  await press("Escape");
});

test("on a phone what is inside an option is inside the window", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 700, deviceScaleFactor: 1, mobile: false });
  await press("Escape");
  await press("ArrowLeft");
  await until(() => value('document.querySelector("#left").offsetWidth > 0'), "the left one");
  await still();
  const box = await boxOf("sales");
  for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, box, "right");
  await until(() => value('Boolean(document.querySelector(".menu .item"))'), "the menu");
  await Bun.sleep(200);
  for (let i = 0; i < 3; i++) await press("ArrowDown");
  await press("ArrowRight");
  await until(() => value('document.querySelector("ui-menu-sub-content .item")?.checkVisibility()'), "the levels");
  await Bun.sleep(200);
  expect(await value('[...document.querySelectorAll(".menu")].filter((one) => one.checkVisibility()).every((one) => { const { left, right, top, bottom } = one.getBoundingClientRect(); return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight; })')).toBe(true);
  await press("Escape");
  await Bun.sleep(300);
  await until(async () => { await press("ArrowDown"); await Bun.sleep(100); return value('[...document.querySelectorAll(".menu [data-highlighted]")].at(-1)?.innerText.startsWith("People and agents")'); }, "who is there");
  await press("ArrowRight");
  await until(() => value('[...document.querySelectorAll("ui-menu-sub-content .item")].some((one) => one.checkVisibility() && one.innerText.startsWith("@"))'), "the agents");
  await press("ArrowRight");
  await until(() => value('[...document.querySelectorAll(".menu")].filter((one) => one.checkVisibility()).length === 3'), "what one gets");
  await Bun.sleep(200);
  expect(await value('[...document.querySelectorAll(".menu")].filter((one) => one.checkVisibility()).every((one) => { const { left, right, top, bottom } = one.getBoundingClientRect(); return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight; })')).toBe(true);
  for (let i = 0; i < 3; i++) await press("Escape");
  await until(() => value('!document.querySelector("ui-menu")'), "no menu");
});

test("nothing failed in the page, or was stopped by its security policy", () => expect(errors).toEqual([]));
