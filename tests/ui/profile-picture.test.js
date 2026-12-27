/** The picture of a profile, which is changed in the page, in the window and in the terminal, and is seen wherever somebody is. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { discOf } from "../stickers.js";
import { DOWN, createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const desktop = createDesktop(guri);
const terminal = createTerminal(guri);
const { value } = browser;
const small = discOf(300, 200).toString("base64");
const pictureOf = (name) => guri.agent(name).picture;
const change = (name, picture) => guri.call("PATCH /agents/:name", { name, picture }, { person: "emilia" });

setDefaultTimeout(20_000);
beforeAll(() => {
  const channel = guri.create("sales", "emilia");
  guri.dispatch({ channel, author: "emilia", content: { text: "the first price" } });
});
afterAll(async () => {
  desktop.stop?.();
  terminal.screen?.kill();
  await browser.close();
});

test("in the page, all the ones of a person change at once, and go back to the little animal", async () => {
  await browser.open();
  await browser.login();
  await browser.click("#left .channel .open", "sales");
  await browser.has("#thread .face");
  const looks = () => value('[...document.querySelectorAll(".avatar")].filter((one) => one.who === "emilia").map((one) => one.style.backgroundImage)');
  const before = await looks();
  expect(new Set(before).size).toBe(1);
  await browser.click("#thread .face");
  await browser.has(".does button", "Change picture");
  await value(`(async () => {
    HTMLInputElement.prototype.click = function () {
      const files = new DataTransfer();
      files.items.add(new File([Uint8Array.fromBase64("${small}")], "me.png", { type: "image/png" }));
      this.files = files.files;
      this.dispatchEvent(new Event("change"));
    };
  })()`);
  await browser.click(".does button", "Change picture");
  await browser.has(".does button", "Use the little animal");
  expect(pictureOf("emilia")).toBeTruthy();
  await until(async () => (await looks()).every((one) => one && !before.includes(one)), "none is the animal");
  expect(new Set(await looks()).size).toBe(1);
  expect(await value('[...document.querySelectorAll("#left .me .avatar")].length')).toBe(1);
  await browser.click(".does button", "Use the little animal");
  await until(async () => (await looks()).every((one) => before.includes(one)), "all are the animal");
  expect(pictureOf("emilia")).toBeNull();
  expect(browser.errors).toEqual([]);
});

test("in the window, a file is chosen, and the ones of others cannot be changed", async () => {
  await desktop.open();
  await desktop.login();
  await desktop.press("#sales");
  await desktop.press("Profile of emilia");
  await desktop.press("picture");
  expect(desktop.said("pick")).toEqual({ title: "Change picture", do: ["picture", "emilia"] });
  desktop.image = small;
  await desktop.hear({ act: ["picture", "emilia"], files: ["/a/me.png"] });
  await until(() => desktop.nodes().some(({ t, name }) => t === "image" && name === (pictureOf("emilia") ?? "none")), "the picture");
  await until(() => desktop.sent.some(({ image, data }) => image === pictureOf("emilia") && data), "its bytes");
  await desktop.press("animal");
  await until(() => pictureOf("emilia") === null, "the animal");
  await until(() => !desktop.nodes().some(({ name }) => /webp$/.test(name)), "no picture");
  desktop.window().hear({ act: ["center", "profile", "ana"] });
  await desktop.sees("Nothing is said about ana");
  expect(desktop.shown()).not.toContain("Change picture");
});

test("in the terminal, the path of a file is written", async () => {
  await terminal.open();
  const path = join(mkdtempSync(join(tmpdir(), "guri-picture-")), "my face.png");
  writeFileSync(path, discOf(30, 60));
  await terminal.press("#sales\r");
  await terminal.sees("the first price");
  await terminal.click("@emilia", { after: "#sales" });
  await terminal.sees("Enter asks for an image");
  await terminal.press("\r");
  await terminal.sees("Path of an image");
  await terminal.press("/nothing.png\r");
  await terminal.sees("there is no image there");
  await terminal.press("\x15", `'${path}'\r`);
  await until(() => pictureOf("emilia"), "the picture");
  await terminal.sees("Use the little animal");
  await terminal.press(DOWN, "\r");
  await until(() => pictureOf("emilia") === null, "the animal");
});
