/** The wiki in the browser, with the mouse and with the keyboard. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { Fatal } from "../../src/guri.js";
import { createBrowser } from "../browser.js";
import { addTasks, createGateway, provider, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, open, opens, press, value, write } = createBrowser(guri);
const type = (text) => cdp("Input.insertText", { text });
const names = async (text) => {
  await has(".pages .small");
  await value('document.activeElement.select?.()');
  await write(text);
};
const title = (text) => has(".wiki h1", text);

beforeAll(async () => {
  await open();
  await login();
}, 30_000);
afterAll(close);

test("a page is written in the field of the messages, and is read with its links", async () => {
  await click(".view-link", "Wiki");
  await has(".wiki .quiet", "What you write below is the first part of the page");
  await opens("Wiki");
  await write("We go to [[Lisbon trip]] in `[[code]]`");
  await has(".part", "We go to Lisbon trip in [[code]]");
  await gone(".wiki .quiet", "Nothing here yet");
  await click(".page-link.missing", "Lisbon trip");
  await title("Lisbon trip");
  await opens("Lisbon trip");
  await click(".pages .row", "Home");
  await has(".page-link:not(.missing)", "Lisbon trip");
});

test("a page is made from the list, alone or inside another one, and gets another name", async () => {
  await click(".pages [aria-label='New page']");
  await names("prices");
  await title("Prices");
  await click(".pages .row", "Lisbon trip");
  await title("Lisbon trip");
  await click(".pages .row.current .open");
  await click(".pages .row.current [aria-label='What to do with this page']");
  await click(".menu .item", "New page inside…");
  await names("museums");
  await title("Museums");
  await click(".pages .row.current .open");
  await click(".pages .row.current [aria-label='What to do with this page']");
  await click(".menu .item", "Rename…");
  await names("where to eat");
  await title("Where to eat");
  await opens("Where to eat");
});

test("a page is read by its title everywhere, and is never called a channel", async () => {
  expect(await value('document.querySelector("#chat").innerText.toLowerCase().includes("wiki/lisbon")')).toBe(false);
  expect(await value('document.querySelector("#header h1").textContent + "|" + document.title')).toBe("Wiki/Lisbon trip/Where to eat|Where to eat · guri");
  await click("#where .place", "Where to eat");
  await type("where to");
  await has(".option", "Where to eat");
  expect(await value('[...document.querySelectorAll(".option")].some((one) => one.textContent.includes("#wiki"))')).toBe(false);
  expect(await value('[...document.querySelectorAll(".option")].find((one) => one.textContent.includes("Where to eat")).querySelector(".icon").getAttribute("style")')).toContain("/book.svg");
  await press("Escape");
  await gone(".option");
  await click("#header [aria-label='What to do with it']");
  await has(".menu", "Notify me of");
  expect(await value('document.querySelector(".menu").innerText.startsWith("Where to eat")')).toBe(true);
  await press("Escape");
  await gone(".menu");
});

test("a part is changed where it is, with its changes", async () => {
  await write("Two places near the river");
  await click(".part .text", "Two places");
  await click(".part-edit");
  await type(", open on Mondays");
  await press("Enter"); // a line more
  await click(".part button", "Save");
  await has(".part .text", "Two places near the river, open on Mondays");
  await click(".part .changed", "edited by emilia");
  await click(".change .open", "emilia changed the text");
  await has(".change .version", "Two places near the river");
  await press("Escape");
});

test("what is half written in a part is still there after the changes of another one", async () => {
  await write("Closed in winter");
  await click(".part .text", "Closed in winter");
  await click(".part:last-child .part-edit");
  await type(" and in autumn");
  await click(".part .changed", "edited by emilia");
  await has(".change");
  await click(".of-log .button", "Back");
  await click(".part button", "Save");
  await has(".part .text", "Closed in winter and in autumn");
});

test("what guri says when an agent could not finish is not for changing", async () => {
  provider.answers.push(new Fatal("no credits are left"));
  await write("@guri write the prices");
  await has(".part .text", "could not finish");
  expect(await value('[...document.querySelectorAll(".part")].at(-1).querySelector(".part-edit").checkVisibility()')).toBe(false);
});

test("what an agent did in a page is said with its title", async () => {
  const region = () => value('document.querySelector(".unseen-text").textContent');
  provider.answers.push(Bun.sleep(300).then(() => "from ten to six")); // the page has to see that it works
  await write("@guri write the hours");
  await until(async () => /^guri (answered|finished) in Where to eat$/.test(await region()), region);
});

test("a task that was asked for in a page is at its end until it is done", async () => {
  const task = { agent: "guri", state: "working", step: "", result: "", since: Date.now() };
  addTasks(guri, { "guri/emilia/hours": task });
  const child = guri.create("guri/emilia/hours", "emilia", "guri");
  guri.dispatch({ channel: guri.channelId("wiki/lisbon trip/where to eat"), author: "guri", content: { text: "opened a task", child } });
  await has(".wiki .task-line", "Working now");
  task.state = "done";
  guri.onChange();
  await gone(".wiki .task-line");
});

test("Ctrl+X gives the keys to the page, and Escape gives them back", async () => {
  const control = async (key, code) => { for (const type of ["rawKeyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: code, modifiers: 2 }); };
  const pick = () => control("x", 88);
  await pick();
  await has(".pages .row.chosen");
  await until(async () => { await press("ArrowDown"); return value('document.querySelector(".pages .chosen")?.textContent.includes("Lisbon trip")'); }, "Lisbon trip is chosen");
  await control("o", 79);
  await until(() => value('Boolean(document.querySelector(".menu")?.innerText.startsWith("Lisbon trip"))'), "the options of the chosen one");
  await click(".menu .item", "Rename…");
  await until(() => value('document.querySelector(".pages .small")?.value === "lisbon trip"'), "its name");
  await press("Escape");
  await gone(".pages .small");
  await pick();
  await until(async () => { await press("ArrowDown"); return value('document.querySelector(".pages .chosen")?.textContent.includes("Lisbon trip")'); }, "Lisbon trip is chosen");
  await press("Enter");
  await title("Lisbon trip");
  await pick();
  await press("Escape");
  await gone(".pages .row.chosen");
  await type("to write");
  expect(await value("document.activeElement.value")).toBe("to write");
  expect(errors).toEqual([]);
});
