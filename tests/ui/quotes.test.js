/** Answering one message on the page, with the mouse, the keys and a finger. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, open, opens, press, still, value, write } = createBrowser(guri);
const control = async (key, code) => { for (const type of ["rawKeyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: code, modifiers: 2 }); };
const type = (text) => cdp("Input.insertText", { text });
const quoteOf = (text) => guri.find("m.content ->> '$.text' = ?", text)[0]?.content.quote;
const say = (text, author = "ana") => guri.send(text, { channel: "sales", author }).id;
let plan;

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.join("sales", "ana");
  say("the oldest");
  for (let i = 0; i < 510; i++) say(`line ${i}`);
  plan = say("the **plan** is ready");
  for (let i = 0; i < 40; i++) say(`after ${i}`);
  await open();
  await login();
  await write("#sales");
  await opens("#sales");
}, 30_000);
afterAll(close);

test("a message is quoted with its button, and a click on the quote goes to it", async () => {
  await click(".message .text", "the plan is ready");
  await click(".message:hover .quote");
  await has("#quoting", "ana the plan is ready");
  expect(await value("document.activeElement.id")).toBe("field");
  await press("Escape");
  await gone("#quoting");
  await click(".message:hover .quote");
  await write("when?");
  await has(".message .quoted", "ana the plan is ready");
  await gone("#quoting");
  expect(quoteOf("when?")).toBe(plan);
  await click(".message .quoted", "ana the plan is ready");
  await has(".message.chosen", "the plan is ready");
  expect(await value('(() => { const { top, bottom } = document.querySelector(".message.chosen").getBoundingClientRect(); return top > 60 && bottom < 700; })()')).toBe(true);
});

test("the keys do the same, and a Backspace takes the quote away", async () => {
  await click("#field");
  await control("x", 88);
  await press("q", "q");
  await has("#quoting", "emilia when?");
  await press("Backspace");
  await gone("#quoting");
  await opens("#sales");
  await control("x", 88);
  await press("g", "g");
  await has(".message.chosen", "the plan is ready");
});

test("the quote is there after another channel and after the page is loaded again", async () => {
  await click(".message.chosen .text", "the plan is ready");
  await click(".message:hover .quote");
  await type("half");
  await click("#left .channel", "terminal");
  await opens("#terminal");
  await gone("#quoting");
  await click("#left .channel", "sales");
  await has("#quoting", "ana");
  await value("window.old = true, location.reload()");
  await until(() => value('!window.old && document.readyState === "complete" && !document.querySelector("#door")'), "the page again");
  await has("#quoting", "ana");
  await click("#quoting button");
  await gone("#quoting");
  await value('document.querySelector("#field").value = ""');
});

test("a quote of an old message brings the ones in between, and one that was taken back says so", async () => {
  const old = guri.find("m.content ->> '$.text' = 'the oldest'")[0].id;
  guri.send("remember it?", { channel: "sales", author: "ana", quote: old });
  await click(".message .quoted", "ana the oldest");
  await has(".message.chosen", "the oldest");
  await value('document.querySelector("#latest").click()');
  guri.sql("UPDATE messages SET content = jsonb_remove(content, '$.text') WHERE id = ?", old);
  guri.onChange({ id: old, channel: guri.channelId("sales") });
  await has(".message .quoted:disabled", "This message is not available");
});

test("on a phone one button has all that can be done, and the field gets the keyboard", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "hover", value: "none" }, { name: "pointer", value: "coarse" }] });
  say("from a phone");
  await has(".message .text", "from a phone");
  await still();
  const tap = async (selector, text) => {
    await has(selector, text);
    await still();
    const at = await value(`(() => { const { x, y, width, height } = [...document.querySelectorAll(${JSON.stringify(selector)})].findLast((one) => one.checkVisibility() && one.textContent.includes(${JSON.stringify(text)})).getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`);
    await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await tap(".message .text", "from a phone");
  await tap(".message .more", "");
  await has(".menu .item", "Copy");
  await tap(".menu .item", "Quote");
  await has("#quoting", "from a phone");
  await until(() => value('document.activeElement.id === "field"'), "the field has the keyboard");
  expect(errors).toEqual([]);
});

test("a thread is opened with its first answer, and then from the message", async () => {
  const { id } = guri.find("m.content ->> '$.text' = 'from a phone'")[0];
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await cdp("Emulation.setEmulatedMedia", { features: [] });
  await click("#quoting button");
  await click(".message .text", "from a phone");
  await click(".message:hover .thread");
  await has("#quoting", "Thread · ana from a phone");
  await write("go on");
  await opens("go on");
  await has(".message .quoted", "ana from a phone");
  expect(quoteOf("go on")).toBe(id);
  await click(".message .quoted", "ana from a phone");
  await opens("#sales");
  await has(".message.chosen", "from a phone");
  await click(".message .answers", "1 answer");
  await opens("go on");
  expect(errors).toEqual([]);
});
