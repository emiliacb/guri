/** What is written on a phone is on the screen while its keyboard is open, also on its side. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addChats, createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, close, errors, gone, has, login, open, opens, still, tap, value } = createBrowser(guri);
const [WIDE, HIGH] = [852, 393];
const size = (width, height) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: true });
/** The one of an iPhone goes over the page, and the one of an Android makes it shorter. */
const KEYBOARDS = {
  iPhone: (height) => value(`delete visualViewport.height, ${height} < innerHeight && Object.defineProperty(visualViewport, "height", { configurable: true, value: ${height} }), visualViewport.dispatchEvent(new Event("resize"))`),
  Android: (height) => size(WIDE, height),
};
const isWhole = (selector, height) => until(async () => {
  await still();
  return value(`(({ top, bottom }) => top >= 0 && bottom <= ${height})(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`);
}, `${selector} is over the keyboard`);
const isSeen = (selector) => value(`Boolean(document.querySelector(${JSON.stringify(selector)})?.checkVisibility())`);
const visit = async (hash, name) => {
  await value(`location.hash = ${JSON.stringify(hash)}`);
  await opens(name);
};

setDefaultTimeout(20_000);
beforeAll(async () => {
  const path = "guri/emilia/prices";
  addChats(guri, { [path]: { agent: "guri", by: "guri", from: null, state: "needs", step: "", since: Date.now(), result: "", needs: { id: 7, failed: false, text: "May I?", questions: [
    { text: "May I take the old build away, and tell it to all the people of the channel?", why: "The disk is full. It cannot be taken back.", many: false, options: [{ title: "Yes" }, { title: "No" }] },
  ] } } });
  guri.editChannel(guri.channelId(path), { goal: "the page has the prices" });
  guri.create("sales", "emilia");
  for (let i = 0; i < 30; i++) guri.send(`line ${i}`, { channel: guri.channelId("sales"), author: "emilia" });
  guri.create("wiki", "emilia");
  guri.create("wiki/long", "emilia");
  guri.send(Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n\n"), { channel: guri.channelId("wiki/long"), author: "emilia" });
  await open();
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await size(WIDE, HIGH);
}, 30_000);
afterAll(close);

test("the password of the login is over the keyboard", async () => {
  await has("#door input[type=password]");
  await value('document.querySelector("#door input[type=password]").focus()');
  await KEYBOARDS.iPhone(173);
  await isWhole("#door input[type=password]", 173);
  await KEYBOARDS.iPhone(HIGH);
  await login();
});

for (const [phone, keyboard] of Object.entries(KEYBOARDS)) test(`on its side with the keyboard of an ${phone}, one sees what one writes`, async () => {
  await visit("#/@guri/prices", "prices");
  await has("#question");
  await tap("#field");
  await keyboard(180);
  await isWhole("#field", 180);
  await isWhole("#question", 180);
  await keyboard(HIGH);
  await has("#header");

  await visit("#/channels/sales", "#sales");
  await has("#thread .message", "line 29");
  await value('[...document.querySelectorAll("#thread .message")].at(-1).querySelector(".more").click()');
  await tap(".menu .item", "Quote");
  await has("#quoting");
  await value('document.querySelector("#field").focus()');
  await keyboard(180);
  await isWhole("#box", 180);
  await keyboard(HIGH);
  await tap("#quoting button.icon-button");
  await gone("#quoting");

  await value('[...document.querySelectorAll("#thread .message")].at(-1).querySelector(".more").click()');
  await tap(".menu .item", "Edit");
  await has("#thread textarea");
  await keyboard(180);
  await isWhole("#thread textarea", 180);
  await tap("#thread form button", "Cancel");
  await gone("#thread textarea");
  await keyboard(HIGH);
});

test("the line of a page of the wiki that is written is over the keyboard, and under its tools", async () => {
  await value("location.hash = '#/channels/wiki/long'");
  await tap('[aria-label^="Edit"]');
  await has(".writer .rubric", "line 29");
  await value(`(() => {
    const line = [...document.querySelectorAll(".writer .rubric *")].findLast((one) => one.textContent.trim() === "line 15");
    getSelection().collapse(document.createTreeWalker(line, NodeFilter.SHOW_TEXT).nextNode(), 2);
  })()`);
  await KEYBOARDS.iPhone(180);
  await until(() => value(`(() => {
    const { top, bottom } = getSelection().getRangeAt(0).getBoundingClientRect();
    const tools = [...document.querySelectorAll(".format-bar")].find((one) => one.checkVisibility());
    return bottom <= 180 && top >= tools.getBoundingClientRect().bottom;
  })()`), "the line of the cursor is seen");
  await KEYBOARDS.iPhone(HIGH);
});

test("the last field of a page of the settings is over the keyboard, and what stays covered after it is not one", async () => {
  await size(390, 760);
  await value("location.hash = '#/settings/advanced'");
  await has("#page input");
  await value('[...document.querySelectorAll("#page input")].filter((one) => one.checkVisibility()).at(-1).id = "last", document.querySelector("#last").focus({ preventScroll: true })');
  await KEYBOARDS.iPhone(420);
  await isWhole("#last", 420);
  await KEYBOARDS.iPhone(736); // 24 pixels less, as iOS 26 can leave it
  expect(await value("document.body.offsetHeight")).toBe(760);
  await KEYBOARDS.iPhone(760);
});

test("the field goes with the keyboard at once when it is touched and when it is left, as the last time, and comes back if there was none", async () => {
  await size(390, 760);
  await visit("#/channels/sales", "#sales");
  await has("#thread .message", "line 29");
  const bottom = (selector) => value(`Math.round([...document.querySelectorAll("${selector}")].at(-1).getBoundingClientRect().bottom)`);
  const isAt = (height) => until(async () => { const at = await bottom("#box"); return at <= height && at > height - 30; }, `the field is at ${height}`);
  await tap("#field");
  await KEYBOARDS.iPhone(430); // the first time nobody knew how tall it is
  await isAt(430);
  await value('document.querySelector("#field").blur()');
  await isAt(760); // and the browser still says that it is there
  await KEYBOARDS.iPhone(760);
  await still();
  const [field, message] = [await bottom("#box"), await bottom("#thread .message")];
  await cdp("Animation.setPlaybackRate", { playbackRate: 0.001 });
  await value('document.querySelector("#field").focus()');
  expect(await value("document.body.offsetHeight")).toBe(430);
  expect(Math.abs(await bottom("#box") - field)).toBeLessThan(3); // from where it was
  expect(Math.abs(await bottom("#thread .message") - message)).toBeLessThan(40); // less what comes out behind the field
  await cdp("Animation.setPlaybackRate", { playbackRate: 20 });
  await isAt(430);
  expect(await bottom("#thread .message")).toBeLessThan(430);
  await isAt(760); // no keyboard came
  await value('document.querySelector("#field").blur(), document.querySelector("#field").focus()');
  expect(await value("document.body.offsetHeight")).toBe(760); // and it is not expected again
  await until(() => value('document.querySelector("#view").style.marginTop === ""'), "all the room is of the messages again");
});

test("the start stays where it is, and the field goes over it", async () => {
  await value("document.activeElement.blur(), location.hash = ''");
  await has("#start");
  await tap("#field");
  await KEYBOARDS.iPhone(430);
  await value('document.querySelector("#field").blur()');
  await KEYBOARDS.iPhone(760);
  await still();
  const boxOf = (selector) => value(`(({ top, bottom }) => [top, bottom].map(Math.round))(document.querySelector("${selector}").getBoundingClientRect())`);
  const [top] = await boxOf("#start .columns");
  await cdp("Animation.setPlaybackRate", { playbackRate: 0.001 });
  await value('document.querySelector("#field").focus()');
  expect(await value("document.body.offsetHeight")).toBe(430);
  expect((await boxOf("#start .columns"))[0]).toBe(top);
  expect((await boxOf("#start"))[1]).toBeGreaterThan(600); // what the field did not reach yet is still seen
  await cdp("Animation.setPlaybackRate", { playbackRate: 20 });
  await until(async () => (await boxOf("#start"))[1] < 430, "it ends over the field");
  expect((await boxOf("#start .columns"))[0]).toBe(top);
  await value("document.activeElement.blur()");
  await still();
});

test("the button to the latest messages is not over a message that is written again", async () => {
  await visit("#/channels/sales", "#sales");
  await has("#thread .message", "line 29");
  await value('document.querySelector("#scroll").scrollTop = 0');
  await has("#latest");
  await value('document.querySelector("#thread .message .edit").click()');
  await has("#thread textarea");
  expect(await isSeen("#latest")).toBe(false);
  expect(errors).toEqual([]);
});
