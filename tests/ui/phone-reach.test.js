/** What a phone has to leave room for: what a finger presses, what is read, and the camera. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addRoutine, createGateway, until } from "../setup.js";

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
async function visit(name) {
  await tap('#header [aria-label="Show the left sidebar"]');
  await has("#left");
  await until(async () => (await boxOf("#left")).left === 0, "the drawer is in its place");
  await tap("#left .channel .open", name);
  await opens(`#${name}`);
  await gone("#left");
}

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.create("prices-of-all", "emilia");
  guri.join("prices-of-all", "guri");
  await open();
  await login();
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await size(390, 760);
  await gone("#left");
}, 30_000);
afterAll(close);

test("a setting with a long choice leaves room to read what it is", async () => {
  await size(320, 640);
  await value("location.hash = '#/settings/advanced'");
  await has("#page .setting > .control button");
  expect(await value('Math.min(...[...document.querySelectorAll("#page .setting > .control:not(:empty)")].map((one) => one.parentNode.firstElementChild.offsetWidth))')).toBeGreaterThanOrEqual(150);
  await size(390, 760);
  await value("history.back()");
  await has("#header");
});

test("the filters of a board are not under the camera of a phone on its side", async () => {
  await cdp("Emulation.setSafeAreaInsetsOverride", { insets: { left: 47, right: 47 } });
  await size(700, 360);
  await value("location.hash = '#/board'");
  await tap(".filter-button");
  await has(".sheet .choice", "Any time");
  await still();
  const { left, right } = await boxOf(".sheet .choice");
  expect([left >= 47, right <= 653]).toEqual([true, true]);
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await gone(".sheet .choice");
  await cdp("Emulation.setSafeAreaInsetsOverride", { insets: {} });
  await size(390, 760);
});

test("a piece of the search does not stay as under the mouse after a finger", async () => {
  await value('document.body.append(Object.assign(document.createElement("button"), { className: "piece", textContent: "from" }))');
  const color = () => value('getComputedStyle(document.querySelector("body > .piece")).backgroundColor');
  const before = await color();
  await cdp("DOM.enable");
  await cdp("CSS.enable");
  const { root } = await cdp("DOM.getDocument");
  const { nodeId } = await cdp("DOM.querySelector", { nodeId: root.nodeId, selector: "body > .piece" });
  await cdp("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: ["hover"] });
  expect(await color()).toBe(before);
  await value('document.querySelector("body > .piece").remove()');
});

test("a button of a page of the settings is 44 points", async () => {
  await value("location.hash = '#/settings/profile'");
  await has("#page button", "Edit");
  expect(await value('[...document.querySelectorAll("#page .page button.button, #page .sections .top button")].filter((one) => one.checkVisibility()).map((one) => Math.min(one.offsetWidth, one.offsetHeight) >= 44)')).not.toContain(false);
  await value("history.back()");
  await has("#header");
});

test("what is pressed around the field is 44 points, and does not make it taller", async () => {
  await visit("sales");
  await tap("#field");
  await has("#where .place", "sales");
  expect(await value('[...document.querySelectorAll("#where .place, #where .host, #box .add, #box .send")].filter((one) => one.checkVisibility()).map((one) => Math.min(one.offsetWidth, one.offsetHeight) >= 44)')).not.toContain(false);
  expect(await value('document.querySelector("#box").offsetHeight - document.querySelector("#field").offsetHeight')).toBeLessThanOrEqual(2);
  expect(await value('(({ right, top }) => Boolean(document.elementFromPoint(right - 1, top + 22).closest(".add")))(document.querySelector("#box .add").getBoundingClientRect())')).toBe(true);
  await still();
  expect(await value('(({ left, top, bottom }) => [top + 1, bottom - 1].map((y) => Boolean(document.elementFromPoint(left + 20, y).closest(".place"))))(document.querySelector("#where .place").getBoundingClientRect())')).toEqual([true, true]);
});

test("the place and the computer come out from behind the field while one writes, and stay while there is something for them", async () => {
  const room = () => value('document.querySelector("footer").offsetHeight');
  const isOut = (is) => until(async () => await value('getComputedStyle(document.querySelector("#where")).visibility') === (is ? "visible" : "hidden"), `they are ${is ? "out" : "behind"}`);
  await value("document.activeElement.blur()");
  await isOut(false);
  await still();
  const alone = await room();
  const border = () => value('(({ borderColor, boxShadow, outlineStyle }) => [borderColor, boxShadow, outlineStyle].join())(getComputedStyle(document.querySelector("#box")))');
  const quiet = await border();
  await tap("#field");
  await isOut(true);
  expect(await border()).toBe(quiet); // the caret says where one writes
  expect(await room() - alone).toBe(34);
  await cdp("Input.insertText", { text: "some words" });
  await value("document.activeElement.blur()");
  await still();
  await isOut(true);
  await value('{ const field = document.querySelector("#field"); field.value = ""; field.dispatchEvent(new Event("input", { bubbles: true })); document.activeElement.blur(); }');
  await isOut(false);
  await until(async () => await room() === alone, "the messages have its room again");
});

test("what is pressed in a message and in the search is 44 points", async () => {
  guri.send("```js\n1\n```", { channel: guri.channelId("sales"), author: "emilia" });
  await visit("sales");
  await has("#thread .code > .copy-code");
  const small = (selector) => value(`[...document.querySelectorAll(${JSON.stringify(selector)})].filter((one) => one.checkVisibility()).map((one) => Math.min(one.offsetWidth, one.offsetHeight)).filter((size) => size < 44)`);
  expect(await small("#thread .copy-code, #thread .message-acts .more")).toEqual([]);
  await tap('#header [aria-label^="Search"]');
  await has(".options .operator");
  expect(await small(".options .option")).toEqual([]);
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await gone(".places");
});

test("the name, the face and the quote of a message are pressed on 44 points", async () => {
  const channel = guri.channelId("sales");
  guri.send("a plan", { channel, author: "emilia" });
  guri.send("and this one?", { channel, author: "emilia", quote: guri.find("m.content ->> '$.text' = ?", "a plan")[0].id });
  await has("#thread .quoted", "a plan");
  await still();
  const reach = (selector) => value(`(() => { const one = [...document.querySelectorAll(${JSON.stringify(selector)})].at(-1); one.scrollIntoView({ block: "center" }); const { left, top, height } = one.getBoundingClientRect(); const x = left + 10; const is = (y) => document.elementFromPoint(x, y)?.closest("button") === one; let from = top + height / 2; let to = from; while (is(from - 1)) from--; while (is(to + 1)) to++; return to - from + 1 >= 44; })()`);
  for (const selector of ["#thread .who .face", "#thread .side .face", "#thread button.quoted:not([hidden])"]) expect([selector, await reach(selector)]).toEqual([selector, true]);
});

test("the channels that a message opened are a line that unfolds in its place, and one of them goes to it", async () => {
  for (const name of ["prices", "texts", "photos"]) guri.create(`sales/${name}`, "emilia");
  await has("#thread .opened-go", "and 1 more");
  expect(await value('document.querySelectorAll("#thread .opened-go").length')).toBe(1);
  await tap("#thread .opened-go");
  await has("#thread .opened-go[aria-expanded=true]");
  await has("#thread .opened-go", "photos");
  expect(await value('[document.querySelectorAll("#thread .opened-go").length, [...document.querySelectorAll(".drawer, .menu, .popup")].filter((one) => one.checkVisibility()).length]')).toEqual([4, 0]);
  await opens("#sales");
  await tap("#thread .opened:last-child .opened-go", "photos");
  await opens("#sales/photos");
});

test("a ? in the empty field is only written on a phone", async () => {
  await tap("#field");
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "?", code: "Slash", text: "?", windowsVirtualKeyCode: 191 });
  await until(() => value('document.querySelector("#field").value === "?"'), "it is written");
  await gone(".keys");
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
});

test("going back closes what is open over the page", async () => {
  for (const [what, open] of [
    [".sheet .item", () => tap("#header .more")],
    [".places .options", () => tap("#header .find")],
    [".places .options", async () => { await tap("#field"); await tap("#where .place"); }],
    ["ui-dialog-content.form", () => tap("#page .setting button", "Change")],
    [".shader", () => tap("#page .setting button", "Another")],
  ]) {
    await value("location.hash = '#/channels/prices-of-all'");
    await opens("#prices-of-all");
    await value(`location.hash = '${/Change|Another/.test(open) ? "#/settings/profile" : "#/channels/sales"}'`);
    await has(/Change|Another/.test(open) ? "#page .setting button" : "#thread .message");
    await open();
    await has(what);
    await value("history.back()");
    await gone(what);
    await opens("#prices-of-all");
  }
});

test("on a computer a notification, which changes the address, leaves what is half written", async () => {
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await cdp("Emulation.clearDeviceMetricsOverride");
  await value("location.hash = '#/settings/profile'");
  await has("#page .setting button", "Change");
  await value('[...document.querySelectorAll("#page .setting button")].find((one) => one.textContent === "Change").click()');
  await has("ui-dialog-content.form");
  await cdp("Input.insertText", { text: "half" });
  await value("location.hash = '#/channels/sales'");
  await opens("#sales");
  expect(await value('document.querySelector("ui-dialog-content.form input").value')).toBe("half");
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await gone("ui-dialog-content.form");
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await size(390, 760);
  await gone("#left");
});

test("a phone on its side reads how loaded a computer is, and the name of a routine", async () => {
  await size(852, 393);
  await value("location.hash = '#/settings/machines'");
  await has("#page .meter", "Memory");
  expect(await value('Math.max(...[...document.querySelectorAll("#page .meter > span:first-child")].map((one) => one.offsetHeight))')).toBeLessThan(30);
  await addRoutine(guri);
  await value("location.hash = '#/routines'");
  await tap("#center button", "check the mail");
  await has("#beside h2", "check the mail");
  await still();
  expect((await boxOf("#beside h2")).left).toBeGreaterThanOrEqual((await boxOf(".listing-button")).right);
  await size(390, 760);
});

test("a code that stays at the top has no button to copy under the other one", async () => {
  const channel = guri.channelId("prices-of-all");
  guri.send(`\`\`\`js\n${"1\n".repeat(12)}\`\`\``, { channel, author: "emilia" });
  guri.send("a line\n\n".repeat(60), { channel, author: "guri" });
  await value("location.hash = '#/channels/prices-of-all'");
  await has("#thread .message.stuck .code");
  expect(await value('getComputedStyle(document.querySelector("#thread .message.stuck .copy-code")).visibility')).toBe("hidden");
});

test("nothing failed in the page, or was stopped by its security policy", () => expect(errors).toEqual([]));
