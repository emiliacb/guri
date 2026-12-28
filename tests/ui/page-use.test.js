/** Faults that were found by using the wiki for a long while. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, has, login, open, unfold, value } = createBrowser(guri);
const person = { person: "emilia" };
/** Opens a page that says a text. */
const opens = async (name, text) => {
  await guri.call("POST /wiki/pages", { name, text }, person);
  const title = name[0].toUpperCase() + name.slice(1, 20);
  await click("#left .row .open", title);
  await has(".wiki h1", title);
};
const edits = async () => {
  await click(".mode");
  await has(".part.writable .rubric");
};

beforeAll(async () => {
  await open();
  await login();
  await unfold("Wiki");
}, 60_000);
afterAll(close);

test("the bar of formats is above the title of a page that is written", async () => {
  await opens("bar", "one");
  await edits();
  expect(await value('document.querySelector(".page-bar").getBoundingClientRect().bottom <= document.querySelector(".wiki h1").getBoundingClientRect().top')).toBe(true);
  expect(errors).toEqual([]);
});

test("Edit gives the keys to what is written", async () => {
  await click(".mode"); // Done
  await edits();
  await cdp("Input.insertText", { text: "zero " });
  await until(() => value('document.querySelector(".writer > .rubric").textContent === "zero one"'), "it is typed");
  expect(errors).toEqual([]);
});

test("a long name leaves the one above the page to be read", async () => {
  await opens(`long ${"name ".repeat(30)}end`, "two");
  expect(await value('(() => { const up = document.querySelector("#header h1 .up"); return up.scrollWidth <= up.clientWidth && up.clientWidth > 20; })()')).toBe(true);
  expect(errors).toEqual([]);
});

test("an archived page is only read, also by who opens pages to write them", async () => {
  await guri.call("PUT /wiki/mode", { mode: "source" }, person);
  await guri.call("POST /wiki/pages", { name: "gone", text: "three" }, person);
  await guri.call("PATCH /channels/:channel", { channel: "wiki/gone", status: "archived" }, person);
  await click("#left .row .open", "Wiki");
  await click(".linked", "Gone");
  await has(".wiki .archived");
  await has(".part.body .text", "three");
  expect(await value('Boolean(document.querySelector(".part.writable"))')).toBe(false);
  expect(errors).toEqual([]);
});

test("what says that a page is archived is in the column of its text", async () => {
  const left = (selector) => value(`document.querySelector("${selector}").getBoundingClientRect().x`);
  expect(await left(".wiki .archived span")).toBe(await left(".wiki h1"));
});
