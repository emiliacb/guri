/** Each code is copied apart also in the terminal, as a message is, and in the window with its button. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { UP, createTerminal } from "../terminal.js";

const TEXT = ["run it", "```sh", "echo one", "", "```", "- or", "  ```", "  echo two", "  ```"].join("\n");

const guri = createGateway();
const terminal = createTerminal(guri);
const desktop = createDesktop(guri);
const { click, copied, press, sees } = terminal;
const has = (text) => until(() => existsSync(copied) && readFileSync(copied, "utf8") === text, () => `${JSON.stringify(text)}, and not ${existsSync(copied) && JSON.stringify(readFileSync(copied, "utf8"))}`);

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia"); // the terminal waits for it
  guri.dispatch({ channel: guri.create("code", "emilia"), author: "ana", content: { text: TEXT } });
  await terminal.open();
  await press("#code\r");
  await sees("echo two");
});
afterAll(() => {
  terminal.screen.kill();
  desktop.stop?.();
});

test("in the terminal the keys choose a code and copy it", async () => {
  await press("\x18");
  await sees("q quotes it");
  await press(UP, "c");
  await has("echo two");
  await press("\x18", UP, UP, "\r");
  await has("echo one");
  await press("\x18", "c");
  await has(TEXT);
});

test("in the terminal a click chooses a code, and Copy copies it", async () => {
  await click("echo two");
  await sees("Copy");
  await click("Copy");
  await has("echo two");
});

test("in a page of the terminal too", async () => {
  await guri.call("POST /wiki/pages", { name: "commands", text: "Run it:\n\n```\nbun test\n```" }, { person: "emilia" });
  await press("#wiki/commands\r");
  await sees("bun test");
  await click("bun test");
  await click("Copy");
  await has("bun test");
});

test("the tabs of a code are copied as they are", async () => {
  await guri.call("POST /wiki/pages", { name: "make", text: "Run it:\n\n```make\nall:\n\tbun lint\n```" }, { person: "emilia" });
  await press("#wiki/make\r");
  await sees("bun lint");
  await click("bun lint");
  await click("Copy");
  await has("all:\n\tbun lint");
});

test("in the window each code has its button, which shows that it did it", async () => {
  await desktop.open();
  await desktop.login();
  await desktop.press("#code");
  await desktop.sees("echo two");
  const buttons = () => desktop.nodes().filter(({ label }) => label === "Copy" || label === "Copied");
  const [first, second] = buttons();
  await desktop.press(second.key);
  expect(desktop.said("copy")).toBe("echo two");
  await until(() => buttons()[1].in[0].name === "check", "it says so");
  expect(buttons()[1].label).toBe("Copied");
  await desktop.press(first.key);
  expect(desktop.said("copy")).toBe("echo one");
});
