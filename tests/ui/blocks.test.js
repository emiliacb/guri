/** [[page#^ on the three screens: a block is chosen, gets its id, and the link goes to it and shows it. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { findProgram } from "../../plugins/desktop/window.js";
import { createBrowser } from "../browser.js";
import { createDesktop, hasEditor } from "../desktop.js";
import { createGateway, listView, say, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, open, opens, press, unfold, value } = createBrowser(guri);
const who = { person: "emilia" };
const MANY = Array.from({ length: 60 }, (_, i) => `Line ${i}`).join("\n\n");
const textOf = async (path) => (await guri.call("GET /wiki", { channel: guri.channelId(path) }, who)).page.body.text;
const marked = async (words) => (await textOf("wiki/Recipes")).match(new RegExp(`${words} \\^([a-z\\d]+)$`, "m"))?.[1];

setDefaultTimeout(60_000);
beforeAll(async () => {
  guri.create("wiki", "emilia");
  for (const [name, text] of [["Recipes", `# Bread\n\nWater and flour\n\n${MANY}\n\n- salt from the sea\n- pepper\n- oil of olives\n\n${MANY}`], ["Menu", "Today:"]]) await guri.call("POST /wiki/pages", { name, text }, who);
  guri.create("sales", "emilia");
  await open();
  await login();
}, 60_000);
afterAll(close);

const mode = async (name) => {
  await click("#header .more");
  await click(".menu .item", name);
  await gone(".menu");
};
const isSeen = (node) => value(`(({ top, bottom }) => top >= 0 && bottom <= innerHeight)((${node})?.getBoundingClientRect() ?? { top: -1 })`);

test("in the page, a block that is chosen gets its id, and the link goes to it and shows it", async () => {
  await click("#left .open", "sales");
  await opens("#sales");
  await until(() => value('document.querySelector("#field")?.isContentEditable'), "the field is of Rubric");
  await cdp("Input.insertText", { text: "buy ![[Recipes#^salt" });
  await until(() => value('document.querySelector(".rubric-options:popover-open")?.textContent.includes("salt from the sea")'), "the block is offered");
  expect(await marked("salt from the sea")).toBeUndefined(); // it is only listed
  await press("Enter", "\r");
  await until(() => marked("salt from the sea"), "the id is written");
  const id = await marked("salt from the sea");
  expect(await value('document.querySelector("#field").value')).toBe(`buy ![[Recipes#^${id}]]`);
  await cdp("Input.insertText", { text: " now" });
  await until(() => value('document.querySelector("#field .rubric-drawn")?.shadowRoot.firstChild.shadowRoot.textContent.includes("salt from the sea")'), "the draft shows it");
  await value('document.querySelector("#field").value = ""');

  await say(guri, `buy ![[Recipes#^${id}]] and [[Recipes#^${id}|that one]]`, "sales", "emilia");
  await has("#thread .embed", "salt from the sea");
  expect(await value('document.querySelector("#thread .embed").textContent.includes("pepper")')).toBe(false);
  await click("#thread .page-link", "that one");
  await has(".wiki h1", "Recipes");
  await until(() => isSeen('[...document.querySelectorAll(".wiki .text li")].find((one) => one.textContent.includes("salt"))'), "it goes to it");
  expect(await value('document.querySelector(".wiki .text").textContent.includes("^")')).toBe(false);

  await click("#left .open", "sales");
  await click("#thread .page-link", "that one");
  await mode("Live preview");
  const line = '[...document.querySelectorAll(".writer .rubric > div > div")].find((one) => one.textContent.includes("salt from"))';
  await until(() => value(`Boolean(${line})`), "the field has it");
  expect(await value(`${line}.innerText`)).not.toContain("^");
  await click("#left .open", "sales");
  await click("#thread .page-link", "that one");
  await until(() => isSeen(line), "the field goes to it");
  await mode("Preview");
  expect(errors).toEqual([]);
});

test("a code that is shown alone is as wide as the ones of the page, with its button beside the one that opens it", async () => {
  await guri.call("POST /wiki/pages", { name: "Steps", text: "```sh\nstir\n```\n\n^stir" }, who);
  await guri.call("POST /wiki/pages", { name: "Guide", text: "![[Steps#^stir]]\n\n```\nserve\n```" }, who);
  await click(".view-link", "Wiki");
  await unfold("Wiki");
  await click("#left .open", "Guide");
  await has(".wiki .embed", "stir");
  const [shown, own, copy, opens] = await value('[".embed .code", ".text > .code", ".embed .copy-code", ".embed > .open"].map((one) => document.querySelector(`.wiki .wiki-text ${one}, .wiki .text ${one}`)).map((node) => (({ left, right, height }) => ({ left, right, height }))(node.getBoundingClientRect()))');
  expect([shown.right, copy.right <= opens.left, opens.height]).toEqual([own.right, true, 28]);
  expect(errors).toEqual([]);
});

const desktop = createDesktop(guri, undefined, ["1000", "900"]);
afterAll(async () => {
  await desktop.stop?.();
  desktop.close();
});

test.skipIf(!findProgram())("in the window", async () => {
  await desktop.open();
  await desktop.login();
  await desktop.press(`row ${guri.channelId("sales")}`);
  await desktop.sees("that one");
  await desktop.write("get [[Recipes#^oil");
  await desktop.key("enter"); // the list waits for it
  await until(() => marked("oil of olives"), "the id is written");
  const id = await marked("oil of olives");
  await desktop.key("enter");
  await until(() => guri.find("m.content ->> '$.text' = ?", `get [[Recipes#^${id}]]`).length === 1, "the link is sent");
  await desktop.hear({ act: desktop.nodes().flatMap(({ runs }) => runs ?? []).find(({ s }) => s === "that one").do });
  await until(() => desktop.sent.some(({ top }) => /^block /.test(top)), "it goes to it");
  await desktop.sees("salt from the sea");
  expect(desktop.shown()).not.toContain(`^${id}`);
});

test.skipIf(!hasEditor)("in the window, where the page is written", async () => {
  await desktop.press("channel options");
  await desktop.press("Live preview");
  await desktop.press(`row ${guri.channelId("sales")}`);
  await desktop.sees("that one");
  const before = desktop.sent.length;
  await desktop.hear({ act: desktop.nodes().flatMap(({ runs }) => runs ?? []).find(({ s }) => s === "that one").do });
  const at = (await textOf("wiki/Recipes")).split("\n").findIndex((line) => line.startsWith("- salt"));
  await until(() => desktop.sent.slice(before).some(({ line }) => line === at), "the field goes to its line");
});

test("in the terminal", async () => {
  const terminal = createTerminal(guri);
  await terminal.open();
  await terminal.press("#sales\r");
  await terminal.press("get [[Recipes#^pepper");
  await terminal.sees("pepper  Recipes");
  await terminal.press("\t");
  await until(() => marked("pepper"), "the id is written");
  const id = await marked("pepper");
  await terminal.sees(`get [[Recipes#^${id}]]`);
  await terminal.press("\r");
  await until(() => !terminal.seen().includes("get [["), "it is sent");
  await terminal.click(`Recipes#^${id}`);
  await terminal.sees("• pepper");
  expect(terminal.seen()).not.toContain(`^${id}`);
  await listView(guri);
  await terminal.sees("Menu");
  await terminal.click("Menu");
  await terminal.sees("Today:");
  await terminal.press("\r");
  await terminal.sees("Writing Menu"); // after a block of another page
});
