/** The stickers in the page, on a phone, in the window and in the terminal. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { newFolder } from "../folders.js";
import { createGateway, until } from "../setup.js";
import { discOf } from "../stickers.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const { cdp, click, close, errors, gone, has, login, open, opens, press, value } = browser;
const desktop = createDesktop(guri);
const terminal = createTerminal(guri);
const sales = guri.create("sales", "emilia");
const folder = newFolder();
const data = JSON.stringify(discOf(90, 90).toString("base64"));
const last = () => guri.find("c.path = 'sales' AND m.content ->> '$.text' IS NOT NULL").at(-1).content;
const namesOf = (person) => guri.stickers.of(person).map(({ name }) => name);

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.join("sales", "ana");
  await open();
  await login();
  await click("#left .channel .open", "sales");
  await opens("#sales");
}, 30_000);
afterAll(async () => {
  await close();
  await desktop.stop?.();
  terminal.screen?.kill();
});

test("in the page one is made from an image, and it is in the picker", async () => {
  await click('[aria-label="Stickers"]');
  await has(".picker", "None yet");
  await value(`(() => { const files = new DataTransfer(); files.items.add(new File([Uint8Array.fromBase64(${data})], "My Wave.png", { type: "image/png" })); const input = [...document.querySelectorAll("body > input[type=file]")].at(-1); input.files = files.files; input.dispatchEvent(new Event("change")); })()`);
  await has(".dialog", "New sticker");
  expect(await value('document.querySelector(".dialog input").value')).toBe("my wave");
  await click(".dialog button[type=submit]");
  await until(() => value('document.querySelectorAll(".picker .tile img[src]").length === 1'), "it is in the picker");
  expect(namesOf("emilia")).toEqual(["my-wave"]);
});

test("a click sends it, large and without its name, and what was half written stays", async () => {
  await value('document.querySelector("#field").value = "half written"');
  await click('.tile[aria-label="Send my-wave"]');
  await until(() => value('Boolean(document.querySelector("#thread .sticker img")?.naturalWidth)'), "it is in the conversation");
  await gone(".picker");
  expect(last()).toEqual({ text: ":my-wave:", sticker: expect.any(String) });
  expect(await value('(({ width, height }) => [width, height])(document.querySelector("#thread .sticker").getBoundingClientRect())')).toEqual([160, 160]);
  expect(await value('document.querySelector("#thread .text").innerText.trim() + "|" + getComputedStyle(document.querySelector("#thread .sticker")).backgroundColor')).toBe("|rgba(0, 0, 0, 0)");
  expect(await value('document.querySelector("#thread .message .edits").querySelectorAll("button:not([hidden])").length')).toBe(0);
  expect(await value('document.querySelector("#field").value')).toBe("half written");
  await value('document.querySelector("#field").value = ""');
});

test("the one of somebody else is saved from its message", async () => {
  guri.stickers.add("ana", "sun", await guri.stickers.keep(discOf(80, 80, [240, 180, 40]).toString("base64")));
  guri.send(":sun:", { channel: sales, author: "ana" });
  await until(() => value('document.querySelectorAll("#thread .sticker img[src]").length === 2'), "it is there");
  await value('document.querySelector("#thread .message:last-child [aria-label=\\"Save this sticker\\"]").click()');
  await until(() => namesOf("emilia").includes("sun"), "it is one of hers");
  await until(() => value('document.querySelector("#thread .message:last-child [aria-label=\\"Save this sticker\\"]").hidden'), "it cannot be saved again");
});

test("its name is completed while it is written", async () => {
  await value('document.querySelector("#field").focus()');
  await cdp("Input.insertText", { text: ":su" });
  await has(".words .option", ":sun:");
  await press("Enter", "\r");
  await press("Enter", "\r");
  await until(() => last().text === ":sun:" && value('document.querySelectorAll("#thread .sticker").length === 3'), "it was sent");
  expect(errors).toEqual([]);
});

test("on a phone the picker fits and a finger can press each one", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await click('[aria-label="Stickers"]');
  await until(() => value('document.querySelectorAll(".picker .tile img[src]").length === 2'), "they are there");
  const box = await value('(({ left, right, top, bottom }) => ({ left, right, top, bottom }))(document.querySelector(".picker").getBoundingClientRect())');
  expect(box.left >= 0 && box.right <= 390 && box.top >= 0 && box.bottom <= 760).toBe(true);
  expect(await value('Math.min(...[...document.querySelectorAll(".tile")].map((one) => one.getBoundingClientRect().width))')).toBeGreaterThanOrEqual(44);
  await click('.tile[aria-label="Send sun"]');
  await gone(".picker");

  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "hover", value: "none" }] });
  guri.stickers.add("ana", "rose", await guri.stickers.keep(discOf(70, 70, [210, 90, 130]).toString("base64")));
  guri.send(":rose:", { channel: sales, author: "ana" });
  const place = await until(() => value(`(() => {
    const save = document.querySelector('#thread .message:last-child [aria-label="Save this sticker"]:not([hidden])');
    const { x, y, width, height } = save?.getBoundingClientRect() ?? {};
    const at = { x: x + width / 2, y: y + height / 2 };
    return save && save.contains(document.elementFromPoint(at.x, at.y)) ? at : undefined;
  })()`), "it can be saved without a mouse");
  await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [place] });
  await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await until(() => namesOf("emilia").includes("rose"), "it is one of hers");
});

test("in the window one is made, sent and saved", async () => {
  await desktop.open();
  await desktop.login();
  await desktop.press("#sales");
  const drawn = () => desktop.nodes().filter(({ t, maxw }) => t === "image" && maxw === 160);
  await until(() => drawn().length === 5, "the ones of the conversation");
  await until(() => desktop.sent.some(({ image, data }) => image === drawn()[0].name && data), "their pictures");
  const path = join(folder, "Moon.png");
  writeFileSync(path, discOf(60, 60, [90, 90, 160]));
  await desktop.press("stickers");
  await desktop.press("New sticker");
  expect(desktop.said("pick").do).toEqual(["sticker"]);
  await desktop.hear({ act: ["sticker"], files: [path] });
  await desktop.sees("New sticker");
  await desktop.press("save");
  await desktop.press("Send moon");
  await until(() => last().text === ":moon:", "it was sent");
  await until(() => drawn().length === 6, "it is drawn");

  guri.stickers.add("ana", "leaf", await guri.stickers.keep(discOf(50, 50, [40, 150, 80]).toString("base64")));
  guri.send(":leaf:", { channel: sales, author: "ana" });
  await desktop.press("Save this sticker");
  await until(() => namesOf("emilia").includes("leaf"), "it is one of hers");
});

test("the terminal shows its name, and sends one by it", async () => {
  await terminal.open();
  await terminal.press("#sales\r");
  await terminal.sees("[sticker :leaf:]");
  await terminal.press(":mo");
  await terminal.chooses(":moon:");
  await terminal.press("\r", "\r");
  await until(() => last().text === ":moon:" && last().sticker, "it was sent");
  await terminal.sees("[sticker :moon:]");
});
