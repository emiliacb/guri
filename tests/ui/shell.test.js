import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, provider, until } from "../setup.js";

const guri = createGateway();
const { cdp, clickOn, close, errors, login, mouse, open, opens, press, rows, shows, still, value, write } = createBrowser(guri);
const type = (text) => cdp("Input.insertText", { text });
const has = (selector, text = "") => until(() => value(`[...document.querySelectorAll('${selector}')].some((one) => one.checkVisibility() && one.textContent.includes('${text}'))`), `${selector} with ${text}`);
const gone = (selector) => until(() => value(`![...document.querySelectorAll('${selector}')].some((one) => one.checkVisibility())`), `no ${selector}`);
const thread = () => value('document.querySelector("#thread").innerText');
const says = (text, channel = "sales") => guri.send(text, { channel: guri.channelId(channel), author: "emilia" });
async function middleOf(selector, text) {
  await has(selector, text);
  await still();
  return value(`(() => { const { x, y, width, height } = [...document.querySelectorAll('${selector}')].find((one) => one.checkVisibility() && one.textContent.includes('${text}')).getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`);
}
/** Goes over it first, because some buttons are seen only then, and presses it. */
async function click(selector, text = "") {
  const at = await middleOf(selector, text);
  await mouse("mouseMoved", at, "none");
  for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, at);
}
async function tap(selector, text = "") {
  await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [await middleOf(selector, text)] });
  await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
const slow = (seconds) => { provider.answers = [[["bash", { command: `sleep ${seconds}` }]], "it is done", "and the other one"]; };

beforeAll(async () => {
  for (const path of ["sales", "terminal/trip"]) guri.create(path, "emilia");
  guri.editStatus("doing", { key: "d" });
  await open();
  await login();
}, 30_000);

afterAll(close);

test("everything can be done with only the mouse", async () => {
  await click("#left .plain .act");
  await has("#left .naming .small");
  await type("new place");
  await press("Enter", "\r");
  await opens("#new place");
  await click("#left .channel .open", "terminal");
  await opens("#terminal");
  await click(".card", "trip");
  await opens("#terminal/trip");
  await click("#header .up", "terminal");
  await until(async () => await value('document.querySelector("#header .last").textContent') === "terminal", "it goes up");

  provider.answers = ["hello, person"];
  await click('#tools [aria-label="Name somebody"]');
  await click(".option", "guri");
  await type("hi");
  await click("#tools .send");
  await until(async () => (await thread()).includes("hello, person"), "the answer");

  await click('#header [aria-label^="What to do"]');
  await click(".menu .item", "Rename");
  await has("#header .small");
  await type("console");
  await press("Enter", "\r");
  await until(() => guri.exists("console"), "it has the name");

  await click('#header [aria-label^="What to do"]');
  await click(".menu .item", "Status");
  await click(".menu .item", "New status");
  await has("#header .small");
  await type("later");
  await press("Enter", "\r");
  await until(async () => (await rows("left")).includes("▾ later,console"), "the status");
  await gone("#header .small");
});

test("the button stops the work, and what waits can be written again or removed", async () => {
  slow(20);
  await write("@guri slow");
  await has("#thread .work", "bash");
  await write("@guri one more");
  await has("#waiting", "one more");
  await click("#waiting button", "Edit");
  await until(() => value('document.querySelector("#field").value === "@guri one more"'), "it is in the field");
  await press("Enter", "\r");
  await has("#waiting", "one more");
  await click("#waiting button", "Remove");
  await gone("#waiting button");
  await click("#tools .send");
  await gone("#thread .work");
});

test("a message that arrives changes nothing in what is open", async () => {
  await write("#sales");
  await opens("#sales");
  await click("#where .place");
  await has(".places .small");
  await value("document.activeElement.select()");
  await type("tri");
  says("while the field of the place is open");
  await until(async () => (await thread()).includes("the place is open"), "the message");
  expect(await value('document.activeElement.matches(".places .small") && document.activeElement.value')).toBe("tri");
  await press("Escape");
  await gone(".places .small");

  await click(".me");
  await has(".menu .item", "Log out");
  await value('window.menu = document.querySelector(".menu")');
  says("while the menu is open");
  await until(async () => (await thread()).includes("the menu is open"), "the message");
  expect(await value('window.menu === document.querySelector(".menu") && window.menu.checkVisibility()')).toBe(true);
  await press("Escape");
  await gone(".menu");
});

test("the conversation stays where the person reads", async () => {
  for (let i = 0; i < 40; i++) says(`line ${i}`);
  await until(async () => (await thread()).includes("line 39"), "the messages");
  await until(() => value('(({ scrollTop, clientHeight, scrollHeight }) => scrollTop + clientHeight > scrollHeight - 4)(document.querySelector("#scroll"))'), "it is at the end");
  await value('document.querySelector("#scroll").scrollTop = 300');
  await has("#latest");
  says("the new one");
  await until(async () => (await thread()).includes("the new one"), "it arrived");
  expect(await value('Math.round(document.querySelector("#scroll").scrollTop)')).toBe(300);
  await click("#latest");
  await until(() => value('(({ scrollTop, clientHeight, scrollHeight }) => scrollTop + clientHeight > scrollHeight - 4)(document.querySelector("#scroll"))'), "it goes to the end");
});

test("a row waits to move while the mouse is over the list, and a letter after a click changes nothing", async () => {
  await click("#left .channel .open", "sales");
  await press("d", "d");
  expect(guri.channelRows().find(({ path }) => path === "sales").status ?? "").toBe("");
  await value('document.querySelector("#field").value = ""');
  await click("#left .channel .open", "sales"); // the mouse is in use again
  await Bun.sleep(1_100); // what comes right after a click can move
  const before = await rows("left");
  slow(2);
  guri.send("@guri slow", { channel: guri.channelId("sales"), author: "emilia" });
  await has("#left .channel .pulse");
  expect((await rows("left")).replaceAll(">", "")).toBe(before.replaceAll(">", ""));
  await mouse("mouseMoved", { x: 650, y: 300 }, "none");
  await until(async () => (await rows("left")).includes("▾ working,sales"), "it moves then");
  await until(async () => !(await rows("left")).includes("working"), "it ends", 5_000);
});

test("a routine has a page with an address, and what it asks is a line", async () => {
  guri.routines.create({ first: "2099-01-01T09:00", every: "2h", text: "check the mail" }, { person: "emilia", bot: "guri" });
  await write("#routines");
  await click("#thread .event .asks", "check the mail");
  await has("#routine h1", "check the mail");
  await cdp("Page.reload");
  await has("#routine", "Every 2 hours");
  await press("Escape");
  await gone("#routine");
  await has("#thread .event", "a routine of emilia");
  expect(await value('document.querySelector("#thread .event .author")?.checkVisibility() ?? false')).toBe(false);
});

test("a hidden sidebar is still hidden after the page is loaded again", async () => {
  await click('#right [aria-label^="Hide"]');
  await gone("#right");
  await cdp("Page.reload");
  await has("#left .channel");
  expect(await value('document.querySelector("#right").checkVisibility()')).toBe(false);
  await click('#header [aria-label="Show the direct messages"]');
  await has("#right");
});

test("on a phone everything to press is big enough, and nothing is out of the page", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await gone("#left");
  const small = () => value('[...document.querySelectorAll("button")].filter((one) => one.checkVisibility({ visibilityProperty: true }) && !one.closest(".message")).map((one) => [one.className, one.offsetWidth, one.offsetHeight]).filter(([, width, height]) => Math.min(width, height) < 40).join(" · ")');
  expect(await small()).toBe("");
  await tap('#header [aria-label="Show the channels"]');
  await has("#left .channel");
  await still();
  expect(await small()).toBe("");
  await until(() => value('Math.round(document.querySelector("#left").getBoundingClientRect().left) === 0'), "the drawer is in its place");
  await tap("#left .channel .open", "sales");
  await opens("#sales");
  await gone("#left");
  expect(await value("document.documentElement.scrollWidth")).toBe(390);
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await cdp("Emulation.clearDeviceMetricsOverride");
});

test("the person leaves from their menu", async () => {
  await click(".me");
  await click(".menu .item", "Log out");
  await has('input[type="password"]');
});

test("nothing failed in the page, or was stopped by its security policy", () => expect(errors).toEqual([]));
