/** The picture of a channel, which is changed in its options in the page, in the window and in the terminal, and is seen wherever its icon was. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { findProgram } from "../../plugins/desktop/window.js";
import { createGateway, putFavorite, until } from "../setup.js";
import { discOf } from "../stickers.js";
import { DOWN, createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const desktop = createDesktop(guri, undefined, ["1200", "700"]);
const terminal = createTerminal(guri);
const { value } = browser;
const image = discOf(300, 200);
const pictureOf = () => guri.channelRows().find(({ path }) => path === "sales").picture;
let channel;

setDefaultTimeout(60_000);
beforeAll(() => {
  channel = guri.create("sales", "emilia");
  putFavorite(guri, channel);
  guri.create("secret", "emilia");
  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, secret: { private: true } } });
  guri.dispatch({ channel, author: "emilia", content: { text: "the first price", quiet: true } });
});
afterAll(async () => {
  desktop.stop?.();
  terminal.screen?.kill();
  await browser.close();
});

test("in the page, in the sidebar, Favorites, the top bar, the place and what is looked for", async () => {
  await browser.open();
  await browser.login();
  await browser.click("#left .channel .open", "sales");
  await browser.has("#thread .who");
  await value(`(() => {
    HTMLInputElement.prototype.click = function () {
      const files = new DataTransfer();
      files.items.add(new File([Uint8Array.fromBase64("${image.toString("base64")}")], "sales.png", { type: "image/png" }));
      this.files = files.files;
      this.dispatchEvent(new Event("change"));
    };
  })()`);
  const seen = () => value('["#left", "#header h1", ".chooser", ".places"].map((where) => [...document.querySelectorAll(where + " .pictured")].filter((one) => one.offsetWidth && one.style.backgroundImage.includes("blob:") && !one.children.length).length).join()');
  await browser.click("#header .more");
  await browser.click(".menu .item", "Change picture");
  await until(pictureOf, "the picture");
  await until(async () => await seen() === "1,1,1,0", "the picture is in the page");
  await browser.click("#header .find");
  await browser.cdp("Input.insertText", { text: "sal" });
  await until(async () => await seen() === "1,1,1,1", "the picture is in what is looked for");
  await browser.press("Escape");
  await browser.click("#header .more");
  await browser.click(".menu .item", "Use the icon");
  await until(() => !pictureOf(), "the icon");
  await until(async () => await seen() === "0,0,0,0", "the icons are back");
  await guri.call("PATCH /channels/:channel", { channel: "secret", picture: discOf(200, 300).toString("base64") }, { person: "emilia" });
  await browser.has("#left .pictured[style*='blob:'] > .locked .icon");
  expect(browser.errors).toEqual([]);
});

test.skipIf(!findProgram())("in the window, where a file is chosen", async () => {
  await desktop.open();
  await desktop.login();
  await desktop.press(`row favorite ${channel}`);
  await desktop.sees("the first price");
  const drawn = () => desktop.nodes().filter(({ t, name }) => t === "image" && name === (pictureOf() ?? "none")).length;
  await desktop.press("channel options");
  await desktop.press("Change picture");
  await until(() => desktop.said("pick"), "what chooses a file");
  expect(desktop.said("pick")).toEqual({ title: "Change picture", do: ["picture", channel] });
  desktop.image = image.toString("base64");
  await desktop.hear({ act: ["picture", channel], files: ["/a/sales.png"] });
  await until(() => drawn() === 3, () => `${drawn()} pictures`);
  await until(() => desktop.sent.some(({ image: name, data }) => name === pictureOf() && data), "its bytes");
  await desktop.press("channel options");
  await desktop.press("Use the icon");
  await until(() => !pictureOf(), "the icon");
  const { picture } = guri.channelRows().find(({ path }) => path === "secret");
  const signs = desktop.nodes().find((node) => node.in?.some(({ name }) => name === picture)).in;
  expect(JSON.stringify(signs)).toContain('"name":"lock"');
});

test("in the terminal, where the path of a file is written", async () => {
  await terminal.open();
  const path = join(mkdtempSync(join(tmpdir(), "guri-picture-")), "our sales.png");
  writeFileSync(path, image);
  const option = async (words) => {
    await terminal.press("\x0f");
    await terminal.sees(words);
    await until(async () => { if (terminal.chosen()?.includes(words)) return true; await terminal.press(DOWN); return false; }, words);
    await terminal.press("\r");
  };
  await terminal.press("#sales\r");
  await terminal.sees("the first price");
  await option("Change picture");
  await terminal.sees("Path of an image");
  await terminal.press("/nothing.png\r");
  await terminal.sees("there is no image there");
  await terminal.press("\x15", `'${path}'\r`);
  await until(pictureOf, "the picture");
  await option("Use the icon");
  await until(() => !pictureOf(), "the icon");
});
