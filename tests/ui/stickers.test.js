/** The stickers in the page, on a phone, in the window and in the terminal. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { newFolder } from "../folders.js";
import { createGateway, until } from "../setup.js";
import { discOf } from "../stickers.js";
import { UP, createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const { cdp, click, clickOn, close, errors, gone, has, isHome, login, open, opens, press, value } = browser;
const desktop = createDesktop(guri);
const terminal = createTerminal(guri);
const sales = guri.create("sales", "emilia");
guri.create("ideas", "emilia");
const folder = newFolder();
const data = JSON.stringify(discOf(90, 90).toString("base64"));
const last = () => guri.find("c.path = 'sales' AND m.content ->> '$.text' IS NOT NULL").at(-1).content;
const inIdeas = () => guri.find("c.path = 'ideas' AND m.content -> '$.sticker' IS NOT NULL").map(({ content }) => content.text);
const shot = async (name) => { if (process.env.SHOTS && await Bun.sleep(400) === undefined) await Bun.write(`${process.env.SHOTS}/${name}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64")); };
const picker = async () => { await click('[aria-label="Add"]'); await click(".menu .item", "Stickers"); };
const desktopPicker = async () => { await desktop.press("add"); await desktop.press("Stickers"); };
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
  await picker();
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
  expect(last()).toEqual({ text: ":my-wave:", sticker: expect.any(String), once: expect.any(Number), host: "near" });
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
  await value('document.querySelector("#thread .exchange:last-child .message:last-child [aria-label=\\"Save this sticker\\"]").click()');
  await until(() => namesOf("emilia").includes("sun"), "it is one of hers");
  await until(() => value('document.querySelector("#thread .exchange:last-child .message:last-child [aria-label=\\"Save this sticker\\"]").hidden'), "it cannot be saved again");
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

test("one is removed from the picker, after a question", async () => {
  guri.stickers.add("emilia", "old", await guri.stickers.keep(discOf(30, 30).toString("base64")));
  await picker();
  await until(() => value('document.querySelectorAll(".picker .tile img[src]").length === 3'), "they are there");
  await value(`document.querySelector('.picker [aria-label="Remove old"]').focus()`);
  await shot("picker-remove");
  await click('.picker [aria-label="Remove old"]');
  await has(".dialog", ":old: goes away");
  await shot("picker-question");
  await press("Escape");
  await gone(".dialog");
  expect(namesOf("emilia")).toContain("old");
  await picker();
  await click('.picker [aria-label="Remove old"]');
  await click(".dialog button", "Remove");
  await until(() => !namesOf("emilia").includes("old"), "it is removed");
  await gone(".dialog");
});

test("from the start screen it goes where the place says, asks for it if it is missing, and what was half written stays", async () => {
  const leave = async () => {
    for (let i = 0; i < 2; i++) { await Bun.sleep(150); await press("Backspace"); }
    await until(isHome, "no conversation is open");
  };
  await leave();
  await picker();
  await until(() => value('document.querySelectorAll(".picker .tile img[src]").length === 2'), "they are there");
  await shot("picker-page");
  await click('.tile[aria-label="Send sun"]');
  await has(".missing .option", "ideas");
  expect(await value('document.querySelector("#field").value')).toBe(":sun:");
  await cdp("Input.insertText", { text: "ideas" });
  await press("Enter", "\r");
  await gone(".missing");
  expect(inIdeas()).toEqual([]);
  await press("Enter", "\r");
  await opens("#ideas");
  await until(() => inIdeas().length === 1, "it was sent");

  await leave();
  await cdp("Input.insertText", { text: "half written" });
  await picker();
  await click('.tile[aria-label="Send sun"]');
  await has(".missing .option", "ideas");
  await cdp("Input.insertText", { text: "ideas" });
  await press("Enter", "\r");
  await gone(".missing");
  await picker();
  await click('.tile[aria-label="Send sun"]');
  await until(() => inIdeas().length === 2, "it was sent");
  await opens("#ideas");
  expect(await value('document.querySelector("#field").value')).toBe("half written");
  await value('document.querySelector("#field").select()');
  await press("Backspace");
  await click("#left .channel .open", "sales");
  await opens("#sales");
});

test("on a phone the picker fits and a finger can press each one", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await picker();
  await until(() => value('document.querySelectorAll(".picker .tile img[src]").length === 2'), "they are there");
  await shot("picker-phone");
  const box = await value('(({ left, right, top, bottom }) => ({ left, right, top, bottom }))(document.querySelector(".picker").getBoundingClientRect())');
  expect(box.left >= 0 && box.right <= 390 && box.top >= 0 && box.bottom <= 760).toBe(true);
  expect(await value('Math.min(...[...document.querySelectorAll(".tile")].map((one) => one.getBoundingClientRect().width))')).toBeGreaterThanOrEqual(44);
  await click('.tile[aria-label="Send sun"]');
  await gone(".picker");

  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "hover", value: "none" }] });
  guri.stickers.add("ana", "rose", await guri.stickers.keep(discOf(70, 70, [210, 90, 130]).toString("base64")));
  guri.send(":rose:", { channel: sales, author: "ana" });
  const place = await until(() => value(`(() => {
    const more = document.querySelector('#thread .exchange:last-child .message:last-child:has(.sticker) .message-acts .more');
    const { x, y, width, height } = more?.getBoundingClientRect() ?? {};
    const at = { x: x + width / 2, y: y + height / 2 };
    return more && more.contains(document.elementFromPoint(at.x, at.y)) ? at : undefined;
  })()`), "it can be saved without a mouse");
  await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [place] });
  await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await clickOn(".menu .item", "Save");
  await until(() => namesOf("emilia").includes("rose"), "it is one of hers");
});

test("in the window one is made, sent and saved", async () => {
  await desktop.open();
  await desktop.login();
  await desktop.isHome();
  await desktopPicker();
  await desktop.press("Send sun");
  await until(() => desktop.focus() === "find", "the place has the keys");
  await desktop.write("ideas");
  await desktop.key("enter");
  await until(() => desktop.focus() === "draft", "the text has them again");
  expect(desktop.text("draft")).toBe(":sun:");
  await desktop.key("enter");
  await until(() => inIdeas().length === 3, "it was sent");
  await desktop.press("#sales");
  const drawn = () => desktop.nodes().filter(({ t, maxw }) => t === "image" && maxw === 160);
  await until(() => drawn().length === 5, "the ones of the conversation");
  await until(() => desktop.sent.some(({ image, data }) => image === drawn()[0].name && data), "their pictures");
  const path = join(folder, "Moon.png");
  writeFileSync(path, discOf(60, 60, [90, 90, 160]));
  await desktopPicker();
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
  await desktopPicker();
  await desktop.press("Remove leaf");
  await desktop.sees(":leaf: goes away");
  await desktop.key("left");
  await desktop.key("enter");
  await until(() => !namesOf("emilia").includes("leaf"), "it is removed");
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

test("in the terminal the + has what can be added", async () => {
  await terminal.click("+  Text"); // and not the + of a list
  await terminal.sees("Image from the clipboard");
  await terminal.click("Sticker");
  await terminal.sees("drop an image here");
  await terminal.press("\x7f");
});

test("in the terminal one is made from the path of an image, and removed after a question", async () => {
  const path = join(folder, "Star.png");
  writeFileSync(path, discOf(44, 44, [200, 60, 60]));
  const paste = () => terminal.press(`\x1b[200~${path}\x1b[201~`);
  await terminal.press(":");
  await terminal.sees("drop an image here");
  await paste();
  await until(() => namesOf("emilia").includes("star"), "it has the name of its file");
  await terminal.press("\r");
  await until(() => last().text === ":star:" && last().sticker, "it was sent");
  await terminal.press(":sta");
  await terminal.chooses(":star:");
  await terminal.press("\x0f");
  await terminal.sees(":star: goes away");
  await terminal.press("\r"); // Cancel, which is chosen
  expect(namesOf("emilia")).toContain("star");
  await terminal.press("\x0f", UP, "\r");
  await until(() => !namesOf("emilia").includes("star"), "it is removed");
  await terminal.press("\x15", ":comet");
  await paste();
  await until(() => namesOf("emilia").includes("comet"), "it has the name that was written");
});
