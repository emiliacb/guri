/** The page on a phone, with a finger and with the keyboard over it. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addPlugin, addChats, createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, clickOn, close, errors, gone, has, login, open, opens, still, value } = createBrowser(guri, ["--disable-frame-rate-limit", "--disable-gpu-vsync"]); // each touch waits for a frame
const chats = {};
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
  addChats(guri, chats);
  addPlugin(guri.dir, "dates", `export const read = () => ({ title: "Dates", rows: [{ id: 1, title: "check the mail", text: "1d · next 2026-12-25 09:00 UTC (2026-12-25 06:00 here)", actions: [] }] });`, { "GET /dates": { function: "read", by: "person", help: "the dates", view: "Dates", place: "center", channel: "dates" } });
  await open();
}, 30_000);
afterAll(close);

test("the button to log in can be reached on a phone that is on its side, with the keyboard", async () => {
  await size(740, 200);
  await cdp("Input.synthesizeScrollGesture", { x: 60, y: 150, yDistance: -140, gestureSourceType: "touch" });
  expect((await boxOf("#door .primary")).bottom).toBeLessThanOrEqual(200);
  await size(1300, 760);
  await login();
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await size(390, 760);
  await gone("#left");
});

test("a drawer is as tall as the screen, also when the window was wide before", async () => {
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await cdp("Emulation.clearDeviceMetricsOverride");
  await has("#left");
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await size(390, 760);
  await gone("#left");
  for (const where of ["left", "right"]) {
    await openSide(where);
    expect(await boxOf(`#${where}`)).toMatchObject({ top: 0, bottom: 760 });
    await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await gone(`#${where}`);
  }
});

test("the field of a new channel stays when the drawer leaves", async () => {
  await openSide("left");
  await tap('#left .part-top:has([aria-label="Channels"]) .part-more');
  await tap(".menu .item", "New channel");
  await gone("#left");
  await Bun.sleep(300); // it closed a moment after the drawer
  await has(".places .option", "sales");
  await tap("#header h1");
  await gone(".places");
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
  await cdp("Input.insertText", { text: "@" });
  await has(".words .option");
  expect((await boxOf(".popup.words")).top).toBeGreaterThanOrEqual(0);
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
  await gone(".popup.words");
  await size(390, 760);
});

test("a question leaves the field on the screen, and its options are read whole", async () => {
  const path = "guri/emilia/prices";
  chats[path] = { agent: "guri", by: "guri", from: null, state: "needs", step: "", since: Date.now(), result: "", needs: { id: 7, failed: false, text: "Which price goes first?", questions: [
    { text: "Which price do people see first, the one of each month or the one of the whole year?", why: "It changes the order of the page.", many: false, options: [{ title: "Month", note: "What most pages like this one do, because it looks cheaper to who sees it for the first time" }, { title: "Year, with the discount for who pays the whole of it when it begins" }, { title: "Both" }] },
  ] } };
  guri.channelId(path);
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

test("nothing to press is under the camera, the corners or the bar of the phone", async () => {
  const inside = async (selector, { top = 47, bottom = 726, left = 0, right = 390 } = {}) => {
    await has(selector);
    await still();
    const box = await boxOf(selector);
    expect({ selector, fits: box.top >= top && box.bottom <= bottom && box.left >= left && box.right <= right }).toEqual({ selector, fits: true });
  };
  await cdp("Emulation.setSafeAreaInsetsOverride", { insets: { top: 47, bottom: 34, left: 0, right: 0 } });
  await inside("#header .side");
  await inside("#box");
  await openSide("left");
  await value('document.querySelector("#left .list").scrollTop = 0');
  await inside("#left .hide");
  await inside("#left .me");
  await tap(".me");
  await tap(".menu .item", "Settings");
  await has("#page .sections .open");
  await inside("#page .sections .top button");
  await tap("#page .sections .open", "Profile");
  await inside("#page .page > .top button");
  await inside("#page .page");
  await tap("#page button", "Change");
  await inside(".dialog");
  await tap(".dialog button", "Cancel");
  await gone(".dialog");
  await cdp("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, bottom: 21, left: 47, right: 47 } });
  await size(700, 360);
  await value('document.querySelector("#page .page").scrollTop = 0');
  await inside("#page .page > .top button", { top: 0, bottom: 339, left: 47, right: 653 });
  await value("history.back(), history.back()");
  await has("#header");
  await inside("#header .side", { top: 0, bottom: 339, left: 47, right: 653 });
  await cdp("Emulation.setSafeAreaInsetsOverride", { insets: {} });
  await size(390, 760);
});

test("the keyboard of an iPhone, which goes over the page, leaves the header and the field on the screen", async () => {
  const keyboard = (height, scale = 1) => value(`(() => {
    for (const [key, value] of Object.entries({ height: ${height}, scale: ${scale} })) Object.defineProperty(visualViewport, key, { configurable: true, value });
    visualViewport.dispatchEvent(new Event("resize"));
  })()`);
  for (let i = 0; i < 30; i++) guri.send(`line ${i}`, { channel: guri.channelId("sales"), author: "emilia" });
  await visit("sales");
  await has("#thread .message", "line 29");
  await keyboard(420);
  await until(async () => (await boxOf("#box")).bottom <= 420, "the field is over the keyboard");
  expect((await boxOf("#header")).top).toBe(0);
  await until(() => value('(() => { const all = document.querySelectorAll("#thread .message"); return all[all.length - 1].getBoundingClientRect().bottom <= document.querySelector("footer").getBoundingClientRect().top; })()'), "the last message is still in sight");
  await value('(() => { const field = document.querySelector("#field"); field.value = "a line\\n".repeat(30); field.dispatchEvent(new Event("input", { bubbles: true })); })()');
  await until(async () => (await boxOf("#field")).bottom - (await boxOf("#field")).top > 100, "the field grew");
  expect((await boxOf("#box")).bottom).toBeLessThanOrEqual(420); // also with a long draft
  await value('(() => { const field = document.querySelector("#field"); field.value = ""; field.dispatchEvent(new Event("input", { bubbles: true })); })()');
  await keyboard(300, 2); // a page that somebody made bigger with two fingers
  expect((await boxOf("footer")).bottom).toBeGreaterThan(400);
  await keyboard(760);
  await until(async () => (await boxOf("#box")).bottom > 700, "the page has all its height again");
  await value("delete visualViewport.height, delete visualViewport.scale");
});

test("a phone does not change the names that are written, or make the page bigger to write them", async () => {
  await tap("#where .place");
  await has(".places input");
  expect(await value(`(({ autocapitalize, attributes }) => [autocapitalize, attributes.autocorrect?.value])(${seen(".places input")})`)).toEqual(["none", "off"]);
  await tap("#header h1");
  await gone(".places");
  await value('document.body.append(Object.assign(document.createElement("div"), { className: "select", innerHTML: "<select><option>one" }))');
  expect(await value('getComputedStyle(document.querySelector(".select select")).fontSize')).toBe("16px");
  await value('document.querySelector("body > .select").remove()');
});

test("what goes to another place is big enough for a finger, also in the header", async () => {
  const path = "guri/emilia/prices";
  chats[path].from = guri.channelId("sales");
  guri.onChange();
  await openSide("right");
  await tap("#right .job .open", "prices");
  await gone("#right");
  await has("#goal .up", "Asked in #sales");
  expect(await value('[...document.querySelectorAll("#chat .up")].map((one) => one.offsetHeight)')).toEqual([44, 44]);
  await tap("#goal .up");
  await opens("#sales");
});

test("what a finger presses answers at once, without selecting its text", async () => {
  await openSide("left");
  await still();
  const pressed = () => value(`getComputedStyle(${seen("#left .channel .open")}).backgroundImage`);
  expect(await pressed()).toBe("none");
  const press = async (states) => { // a touch of these tests does not make anything :active
    const { root } = await cdp("DOM.getDocument");
    const { nodeId } = await cdp("DOM.querySelector", { nodeId: root.nodeId, selector: "#left .channel .open" });
    await cdp("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: states });
  };
  await cdp("DOM.enable");
  await cdp("CSS.enable");
  await press(["active"]);
  expect(await pressed()).not.toBe("none");
  await press([]);
  expect(await value(`getComputedStyle(${seen("#left .channel .open")}).userSelect`)).toBe("none");
  await tap("#left .hide");
  await gone("#left");
  expect(await value(`getComputedStyle(${seen("#thread .text")}).userSelect`)).toBe("auto");
});

test("the bar of the phone has the color of the header", async () => {
  for (const scheme of ["light", "dark"]) {
    await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
    const [bar, page] = await value(`[[...document.querySelectorAll("meta[name=theme-color]")].find((one) => matchMedia(one.media).matches)?.content, getComputedStyle(document.body).backgroundColor]`);
    expect(page).toBe(`rgb(${bar?.match(/\w\w/g).map((part) => parseInt(part, 16)).join(", ")})`);
  }
  await cdp("Emulation.setEmulatedMedia", { features: [] });
});

test("the names fill their list, and a menu does not say keys that a finger does not have", async () => {
  await tap("#field");
  await cdp("Input.insertText", { text: "@" });
  await has(".words .option");
  const [list, option] = [await boxOf(".popup.words"), await boxOf(".words .option")];
  expect(list.right - option.right).toBeLessThan(20);
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
  await gone(".popup.words");
  await openSide("left");
  await tap("#left .channel .extra");
  await has(".menu .item", "Rename");
  expect(await value('[...document.querySelectorAll(".menu .item small")].some((one) => one.checkVisibility())')).toBe(false);
  await tap(".menu .item", "Open");
  await gone("#left");
});

test("a table or a code that goes on at the right shows it, and the date of a routine is whole", async () => {
  guri.send("|" + " a |".repeat(8) + "\n|" + "---|".repeat(8) + "\n|" + " word |".repeat(8) + "\n\n```js\n" + "long(); ".repeat(20) + "\n```", { channel: guri.channelId("sales"), author: "emilia" });
  await visit("sales");
  await has("#thread .wide");
  await until(() => value('[...document.querySelectorAll("#thread .wide")].map((one) => getComputedStyle(one).getPropertyValue("--fade-right")).join() === "16px,16px"'), "both show it");
  await openSide("left");
  await tap("#left .view-link .open", "Dates");
  await has(".entry small", "here)");
  expect(await value(`(${seen(".entry small")}).scrollWidth <= (${seen(".entry small")}).clientWidth`)).toBe(true);
});

async function swipe(from, to, { y = 400, until: held } = {}) {
  const move = (type, x) => cdp("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  await move("touchStart", from);
  for (let i = 1; i <= 8; i++) await move("touchMove", from + (to - from) * i / 8);
  await held?.();
  await move("touchEnd");
  await still();
}
test("a finger on the conversation takes out the sidebar of its side, which follows it", async () => {
  await visit("sales");
  await still();
  await swipe(60, 350, { until: () => until(async () => (await boxOf("#left")).right > 200 && (await boxOf("#left")).right < 300, "the drawer is where the finger is") });
  await until(async () => (await boxOf("#left")).left === 0, "it is whole when the finger leaves");
  await swipe(280, 20, { y: 500 }); // on a channel: a title goes with the finger
  await gone("#left");
  await swipe(340, 60);
  await until(async () => (await boxOf("#right")).right === 390, "the right one");
  await tap("#right .hide");
  await gone("#right");
});

test("a swipe is for the phone at its edges, and for what goes sideways or is selected", async () => {
  const nothing = async (...swiped) => {
    await swipe(...swiped);
    await Bun.sleep(100);
    expect(await value('[...document.querySelectorAll("ui-drawer")].some((one) => one.api.isOpen())')).toBe(false);
  };
  await nothing(8, 300);
  await value('document.querySelector("#thread .code .wide").scrollIntoView({ block: "center" })');
  const { top, bottom } = await boxOf("#thread .code .wide");
  await nothing(300, 100, { y: (top + bottom) / 2 });
  expect(await value('document.querySelector("#thread .code .wide").scrollLeft')).toBeGreaterThan(50);
  await value('getSelection().selectAllChildren(document.querySelector("#thread .text"))');
  await nothing(60, 340);
  await value("getSelection().empty()");
});

test("a page that was made bigger moves to the sides with a finger, and does not take out a sidebar", async () => {
  await cdp("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
  await until(() => value("visualViewport.scale === 2"), "it is bigger");
  await Bun.sleep(100); // the mark arrives with an event
  const at = await value("visualViewport.offsetLeft");
  await swipe(...(at > 50 ? [60, 340] : [340, 60]));
  await Bun.sleep(100);
  expect(Math.abs(await value("visualViewport.offsetLeft") - at)).toBeGreaterThan(50);
  expect(await value('[...document.querySelectorAll("ui-drawer")].some((one) => one.api.isOpen())')).toBe(false);
  await cdp("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
  await until(() => value("visualViewport.scale === 1"), "it has its size again");
});

test("a phone that is on its side leaves all its width to the conversation, and a tablet does not", async () => {
  const left = async () => (await boxOf("#conversation")).left;
  await size(844, 1100);
  await until(async () => await left() === 248, "it is beside the conversation");
  await size(844, 390);
  await until(async () => await left() === 0, "it is a drawer");
  await size(390, 760);
  await gone("#left");
});

test("a touch outside of the window of the keys closes it, on a tablet", async () => {
  await size(844, 1100);
  await until(() => value("!document.documentElement.matches('[data-phone]')"), "it is not a phone");
  await value("document.activeElement.blur()");
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "?", code: "Slash", text: "?", windowsVirtualKeyCode: 191 });
  await has(".keys .option", "Searches");
  await still();
  await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: 20 }] });
  await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await gone(".keys");
  await size(390, 760);
  await gone("#left");
});

test("a ? in the empty field is only written on a phone", async () => {
  await tap("#field");
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "?", code: "Slash", text: "?", windowsVirtualKeyCode: 191 });
  await until(() => value('document.querySelector("#field").value === "?"'), "it is written");
  await gone(".keys");
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
});

test("the title of a change that takes two lines has its room", async () => {
  await guri.editChannel(guri.channelId("sales"), { description: "what we sell" }, "somebody-with-a-very-long-name-that-goes-on");
  guri.onChange();
  await visit("sales");
  await tap("#header .more");
  await tap(".menu .item", "Changes");
  await has(".change .open", "somebody");
  expect(await value('(({ offsetHeight, firstChild, lastChild }) => offsetHeight - lastChild.offsetHeight)(document.querySelector(".change .open"))')).toBeGreaterThanOrEqual(12);
  await tap(".of-log .small-button", "Back");
  await gone(".changes");
});

test("a narrow window with a mouse is not a phone", async () => {
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 500, height: 760, deviceScaleFactor: 1, mobile: false });
  await click('#header [aria-label="Show the left sidebar"]');
  await has("#left");
  await until(async () => (await boxOf("#left")).left === 0, "it is a drawer too");
  await has("#left .view-link", "Dates");
  expect(await value('[...document.querySelectorAll("#left :is(.list, .me)")].map((one) => one.className).join()')).toBe("list,me");
  expect(await value('getComputedStyle(document.querySelector("#left .hide")).opacity')).toBe("1");
  await value('document.querySelector("#left .list").scrollTop = 0');
  await clickOn("#left .channel .open", "place-0", "right");
  await has(".menu .item", "Open");
  expect(await value('document.querySelectorAll(".menu .item > .icon:first-child").length')).toBe(0);
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await gone(".menu");
  await click("#left .hide");
  await gone("#left");
  await value("location.hash = '#/settings'");
  await has("#page .sections .open", "Shortcuts");
  await value("history.back()");
  await gone("#page");
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await size(390, 760);
  await until(() => value("document.documentElement.matches('[data-phone]')"), "it is a phone again");
});

test("the menus of a phone have an icon in each row, and grow up from a button that is low", async () => {
  const id = guri.channelId("place-9");
  await guri.editChannel(id, { description: "the last one" }, "emilia"); // so the menu gets one more option when it is already open
  guri.onChange();
  await openSide("left");
  await tap("#left .channel:has([title^='place-9']) [aria-label='What to do with it']");
  await has(".menu .item", "Changes");
  await still();
  const [menu, row] = [await boxOf(".menu"), await boxOf("#left .channel:has([title^='place-9'])")];
  expect(menu.bottom).toBeLessThanOrEqual(row.bottom);
  expect(menu.top).toBeGreaterThanOrEqual(0);
  expect(await value('[...document.querySelectorAll(".menu .item")].filter((one) => one.checkVisibility()).map((one) => one.offsetHeight >= 44 && one.firstChild.matches(".icon"))')).toEqual(Array(7).fill(true));
  await tap(".menu .item", "Open");
  await opens("#place-9");
  await gone("#left");
});

test("the person is at the bottom of the left sidebar, the last row can leave them free, and a view is one tap away", async () => {
  await visit("sales");
  await openSide("left");
  await value('document.querySelector("#left .list").scrollTop = 9999');
  await still();
  expect((await boxOf("#left .me")).top).toBeGreaterThanOrEqual(await value('[...document.querySelectorAll("#left .list .row")].at(-1).getBoundingClientRect().bottom'));
  guri.create("dates", "emilia");
  guri.join("dates", "guri");
  guri.send("one more", { channel: guri.channelId("dates"), author: "guri" });
  await has("#left .view-link:has(.news:not([hidden]))", "Dates");
  await tap("#left .view-link .open", "Dates");
  await has("#header .last", "Dates");
  await gone("#left");
  await visit("sales");
});

test("a name that is written in the sidebar stays over the keyboard", async () => {
  await openSide("left");
  await value('document.querySelector("#left .list").scrollTop = 9999');
  await tap("#left .channel:has([title^='place-9']) [aria-label='What to do with it']");
  await tap(".menu .item", "Rename");
  await has("#left .naming .small");
  await size(390, 420);
  await until(async () => (await boxOf("#left .naming .small")).bottom <= (await boxOf("#left .me")).top, "the field is in sight");
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await gone("#left .naming");
  await size(390, 760);
  await tap("#left .channel .open", "place-9");
  await gone("#left");
});

test("the archived are after the rest of the work, and open there", async () => {
  chats["guri/emilia/old"] = { agent: "guri", by: "guri", from: null, state: "archived", step: "", since: Date.now(), result: "it is there", needs: null };
  guri.channelId("guri/emilia/old");
  guri.onChange();
  await openSide("right");
  await has("#right .part-top", "Agents");
  await tap("#right .status .open", "Archived");
  await has("#right .job", "old");
  await tap("#right .hide");
  await gone("#right");
});

test("a phone, which has no keys, does not speak of them", async () => {
  await value("document.activeElement.blur()");
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "?", code: "Slash", text: "?", windowsVirtualKeyCode: 191 });
  await Bun.sleep(100);
  expect(await value('Boolean(document.querySelector(".keys"))')).toBe(false);
  await tap("#header .more"); // now the page is used with the keys, which is when it said them
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 });
  await has(".menu .item", "Rename");
  expect(await value('[...document.querySelectorAll("kbd, .ways, .item small")].some((one) => one.checkVisibility())')).toBe(false);
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await gone(".menu");
  await value("location.hash = '#/settings'");
  await has("#page .sections .open", "Profile");
  await gone("#page .sections .open", "Shortcuts");
  await size(1300, 760);
  await has("#page .sections .open", "Shortcuts");
  await size(390, 760);
  await value("history.back()");
  await has("#header");
});

test("whose work it is can be chosen in a row of avatars, below the title of their part, and a finger on it only moves the row", async () => {
  await openSide("right");
  await still();
  const [top, row, all] = [await boxOf("#right .part-top"), await boxOf("#right .agents"), await boxOf("#right .agent")];
  expect(row.top).toBeGreaterThanOrEqual(top.bottom);
  expect([all.right - all.left, all.bottom - all.top]).toEqual([52, 52]);
  expect(await value('[...document.querySelectorAll("#right .agent")].map((one) => [one.innerText, one.ariaLabel])')).toEqual([["", "The work of everybody"], ["", "The work of guri"]]);
  await swipe(90, 340, { y: all.top + 26 });
  expect((await boxOf("#right")).right).toBe(390);
  await tap('#right .agent[aria-label$="guri"]');
  await has('#right .agent[aria-label$="guri"][aria-pressed="true"]');
  await tap("#right .agent");
  await tap("#right .hide");
  await gone("#right");
});

test("the filters of a board come in a sheet, and beside its columns on a wide page", async () => {
  await value("location.hash = '#/board'");
  await has(".board .goal-card");
  expect((await boxOf("#center")).top).toBe((await boxOf("#header")).bottom);
  await tap(".filter-button");
  await has(".sheet .choice", "guri");
  await until(async () => Math.round((await boxOf(".sheet")).bottom) === 760, "the sheet is in its place");
  await tap(".sheet .choice", "guri");
  await has(".filter-bar .badge", "1");
  await tap(".sheet .choice", "guri");
  await size(1300, 760);
  await has('#conversation > #filters .choice[aria-checked="false"]', "guri");
  await tap(".filter-button");
  await size(390, 760);
  await visit("sales");
});

test("the buttons of the sidebars and the three dots are big on a phone, and do not touch each other", async () => {
  await visit("sales");
  const sizes = (selector) => value(`[...document.querySelectorAll(${JSON.stringify(selector)})].filter((one) => one.checkVisibility()).map((one) => [one.offsetWidth, one.offsetHeight, one.querySelector(".icon").offsetWidth].join())`);
  expect(await sizes("#header .icon-button")).toEqual(["44,44,24", "44,44,24", "44,44,22", "44,44,24"]);
  const [more, side] = [await boxOf("#header .more"), await boxOf('#header [aria-label="Show the right sidebar"]')];
  expect(more.right).toBeLessThanOrEqual(side.left);
  await openSide("left");
  expect(new Set(await sizes("#left [aria-label='What to do with it']"))).toEqual(new Set(["44,44,24"]));
  await tap("#left .hide");
  await gone("#left");
});

test("a long text grows with what is written, and leaves room for its buttons over the keyboard", async () => {
  await value('location.hash = "#/settings/profile"');
  await tap("#page button", "Edit");
  await size(390, 400);
  const height = () => value('document.querySelector("#page textarea").offsetHeight');
  const before = await height();
  await cdp("Input.insertText", { text: "line\n".repeat(6) });
  expect(await height()).toBeGreaterThan(before);
  await cdp("Input.insertText", { text: "line\n".repeat(30) });
  expect(await height()).toBeLessThanOrEqual(160);
  await size(390, 760);
  await tap("#page button", "Cancel");
  await value("history.back()");
  await opens("#sales");
});

test("nothing is over the end of a long line of a message without a name", async () => {
  for (const text of ["first", "Yes. The middle one costs 20% less than last month, and the other two the same"]) guri.dispatch({ channel: guri.channelId("sales"), author: "emilia", content: { text } });
  await has("#thread .exchange:last-child .message.again:last-child .text", "middle one");
  await until(() => value('(({ right, top }) => Boolean(document.elementFromPoint(right - 20, top + 12).closest(".text")))(document.querySelector("#thread .exchange:last-child .message:last-child .text").getBoundingClientRect())'), "the end of its line is what is on top");
});

test("a tap on Wiki opens it and takes the drawer away, and its pages are unfolded when it opens again", async () => {
  for (const path of ["wiki", "wiki/menu"]) guri.create(path, "emilia");
  await visit("sales");
  await openSide("left");
  await tap("#left .view-link .open", "Wiki");
  await gone("#left");
  await has(".wiki");
  await openSide("left");
  await has("#left .open", "Menu");
});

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
  expect(await value('[...document.querySelectorAll("#where .place, #where .host, #box .add, #box .send")].filter((one) => one.checkVisibility()).map((one) => Math.min(one.offsetWidth, one.offsetHeight) >= 44)')).not.toContain(false);
  expect(await value('document.querySelector("#box").offsetHeight - document.querySelector("#field").offsetHeight')).toBeLessThanOrEqual(2);
  expect(await value('(({ right, top }) => Boolean(document.elementFromPoint(right - 1, top + 22).closest(".add")))(document.querySelector("#box .add").getBoundingClientRect())')).toBe(true);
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

test("nothing failed in the page, or was stopped by its security policy", () => expect(errors).toEqual([]));
