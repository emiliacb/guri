import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addViews, createGateway, until, views } from "../setup.js";

const guri = createGateway();
const { boxOf, cdp, close, errors, login, mouse, open: openPage, opens, place, press, shows, value, write } = createBrowser(guri);

beforeAll(async () => {
  for (const path of ["sales", "terminal/trip"]) guri.create(path, "emilia");
  for (const name of ["todo", "doing"]) guri.editStatus(name, { key: name[0] });
  for (const path of ["sales", "terminal"]) guri.editChannel(guri.channelId(path), { status: "doing" });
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
  const evil = "<img src=x onerror=broken=1>";

  guri.editStatus(evil, {});
  await write("#sales");
  await shows("left", "▾ doing,#sales,#terminal");
  await open("#terminal");
  expect(await items()).toBe("Open,See what is inside,Status,New channel inside…,Rename…");
  expect(await value('document.querySelector(".menu .label").innerText')).toBe("#terminal");
  guri.send("hello", { channel: guri.enter("sales", "emilia"), author: "emilia" });
  await Bun.sleep(150);
  expect(await items()).toBe("Open,See what is inside,Status,New channel inside…,Rename…");
  for (let i = 0; i < 3; i++) await press("ArrowDown");
  await chosen("Status");
  await press("ArrowRight");
  await until(async () => (await items()).includes(`No status,todo t,doing d,${evil},`), "the statuses, as text");
  await press("Escape");
  await press("Escape");
  await closed();
  expect(await value("window.broken")).toBeUndefined();
  guri.editStatus(evil, { remove: true });

  await open("#terminal");
  for (let i = 0; i < 3; i++) await press("ArrowDown");
  await press("ArrowRight");
  await until(async () => (await items()).includes("No status"), "the statuses");
  await press("Home");
  await press("Enter", "\r");
  await closed();
  await shows("left", "#terminal,▾ doing,#sales");
  expect(await place()).toContain("#sales");

  await open("#terminal");
  await press("End");
  await press("Enter", "\r");
  await closed();
  expect(await value('document.querySelector("#field").value')).toBe("/rename terminal");
  await opens("#terminal");
  await value('document.querySelector("#field").value = ""');

  await write("#sales");
  await shows("left", "#terminal,▾ doing,#sales");
  await mouse("mouseMoved", await boxOf("#terminal"), "none");
  const dots = await value('(() => { const { x, y } = [...document.querySelectorAll(".more")].find((one) => one.offsetWidth).getBoundingClientRect(); return { x: x + 5, y: y + 5 }; })()');
  for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, dots);
  await until(items, "the menu of the button");
  await Bun.sleep(200);
  expect(await items()).toStartWith("Open,");
  expect(await place()).toContain("#sales");
  await press("ArrowDown");
  await press("Enter", "\r");
  await closed();
  await opens("#terminal");
  await mouse("mouseMoved", { x: 650, y: 300 }, "none");
});

test("each thing of the menu does what it says", async () => {
  const label = () => value('[...document.querySelectorAll(".menu .label")].filter((one) => one.checkVisibility()).map((one) => one.innerText).join()');
  const rightClick = async (text) => {
    const box = await boxOf(text);
    for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, box, "right");
  };
  const choose = async (row, text) => {
    await rightClick(row);
    await until(label, "the menu");
    await Bun.sleep(200); // it is not moving anymore
    const at = await value(`(() => { const { x, y } = [...document.querySelectorAll(".menu .item")].find((one) => one.checkVisibility() && one.innerText.includes("${text}")).getBoundingClientRect(); return { x: x + 12, y: y + 8 }; })()`);
    await mouse("mouseMoved", at, "none");
    for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, at);
    await until(() => value('!document.querySelector("ui-menu") && document.activeElement.id === "field"'), "the menu is closed");
  };
  const status = () => guri.statuses().find(({ name }) => name === "doing");

  await write("#sales");
  await shows("left", "#terminal,▾ doing,#sales");
  await choose("▾ doing", "Change its key");
  await press("x", "x");
  await until(() => status().key === "x", "the key");
  await press("Escape");
  await choose("▾ doing", "Keep it above");
  await until(() => status().pinned, "it is above");
  await shows("left", "▾ doing,#sales,#terminal");
  await choose("▾ doing", "Folded when");
  await until(() => status().collapsed, "it is folded when guri opens");
  await choose("▸ doing", "Folded when");
  await until(() => !status().collapsed, "it is not");
  await choose("▾ doing", "Keep it above");
  await shows("left", "#terminal,▾ doing,#sales");
  await choose("#terminal", "See what is inside");
  await shows("left", "‹#terminal,>trip");
  await press("Escape");
  await choose("#terminal", "New channel inside");
  expect(await value('document.querySelector("#field").value')).toBe("/create terminal/");
  await value('document.querySelector("#field").value = ""');

  await rightClick("#sales");
  await until(async () => await label() === "#sales", "the menu of one row");
  await Bun.sleep(200);
  await rightClick("#terminal");
  await Bun.sleep(400);
  expect(await label()).toBe("#terminal");
  await press("Escape");
  await until(() => value('!document.querySelector("ui-menu") && document.activeElement.id === "field"'), "no menu");
  await mouse("mouseMoved", { x: 650, y: 300 }, "none");
}, 20_000);

test("a row of a view has its actions in the menu, and one that asks still asks", async () => {
  const clickOn = async (selector, text, button) => {
    const box = await value(`(() => { const { x, y } = [...document.querySelectorAll("${selector}")].find((one) => one.textContent.startsWith("${text}")).getBoundingClientRect(); return { x: x + 15, y: y + 10 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, box, button);
  };
  addViews(guri);
  await Bun.sleep(1_500); // the page is loaded again, because there is another plugin
  await until(() => value('document.querySelectorAll("#left .tab").length === 4'), "the tabs");
  await clickOn("#left .tab", "Notes");
  await until(() => value('document.querySelector("#left .channel")?.textContent.startsWith("milk")'), "the view");
  await clickOn("#left .channel", "milk", "right");
  await until(() => value('[...document.querySelectorAll(".menu .item")].map((one) => one.innerText.replace(/\\s+/g, " ")).join() === "taste,throw away x,fail 3,See what is inside"'), "its menu");
  await Bun.sleep(200);
  await clickOn(".menu .item", "throw away");
  await until(() => value('document.querySelector("#drawer").innerText.includes("Is it")'), "the question");
  await clickOn("#drawer .option", "Cancel");
  await until(() => value('!document.querySelector("ui-menu")'), "no menu");
  expect(views.done).toEqual([]);
  await press("Escape");
  await clickOn("#left .tab", "Channels");
  await press("Escape");
});

test("on a phone the statuses of the menu are inside the window", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 700, deviceScaleFactor: 1, mobile: false });
  await press("Escape");
  await press("ArrowLeft");
  await until(() => value('document.querySelector("#left").offsetWidth > 0'), "the left one");
  const box = await boxOf("#sales");
  for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, box, "right");
  await until(() => value('Boolean(document.querySelector(".menu .item"))'), "the menu");
  await Bun.sleep(200);
  for (let i = 0; i < 2; i++) await press("ArrowDown");
  await press("ArrowRight");
  await until(() => value('document.querySelector("ui-menu-sub-content .item")?.checkVisibility()'), "the statuses");
  await Bun.sleep(200);
  expect(await value('[...document.querySelectorAll(".menu")].filter((one) => one.checkVisibility()).every((one) => { const { left, right, top, bottom } = one.getBoundingClientRect(); return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight; })')).toBe(true);
  for (let i = 0; i < 2; i++) await press("Escape");
  await until(() => value('!document.querySelector("ui-menu")'), "no menu");
});

test("nothing failed in the page, or was stopped by its security policy", () => expect(errors).toEqual([]));
