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
  await guri.call("POST /wiki/pages", { name: "first" }, person);
  await unfold("Wiki");
}, 60_000);
afterAll(close);

test("Edit gives the keys to what is written", async () => {
  await opens("bar", "one");
  await edits();
  await cdp("Input.insertText", { text: "zero " });
  await until(() => value('document.querySelector(".writer > .rubric").textContent === "zero one"'), "it is typed");
  expect(errors).toEqual([]);
});

test("a long name leaves the one above the page to be read", async () => {
  await opens(`long ${"name ".repeat(30)}end`, "two");
  expect(await value('(() => { const up = document.querySelector("#header h1 .part"); return up.scrollWidth <= up.clientWidth && up.clientWidth > 20; })()')).toBe(true);
  expect(errors).toEqual([]);
});

test("an archived page is only read, also by who opens pages to write them", async () => {
  await guri.call("PUT /wiki/mode", { mode: "source" }, person);
  await guri.call("POST /wiki/pages", { name: "gone", text: "three" }, person);
  await guri.call("PATCH /channels/:channel", { channel: "wiki/gone", status: "archived" }, person);
  await click("#left .row .open", "Archived");
  await click("#left .row .open", "Gone");
  await has(".wiki .archived");
  await has(".part.body .text", "three");
  expect(await value('Boolean(document.querySelector(".part.writable"))')).toBe(false);
  expect(errors).toEqual([]);
});

test("what says that a page is archived is in the column of its text", async () => {
  const left = (selector) => value(`document.querySelector("${selector}").getBoundingClientRect().x`);
  expect(await left(".wiki .archived span")).toBe(await left(".wiki h1"));
});

test("a page is deleted from its options, once it is asked, and the one inside it goes one level up", async () => {
  await guri.call("POST /wiki/pages", { name: "trip" }, person);
  guri.create("wiki/trip/food", "emilia");
  await click("#left .row .open", "Trip");
  await has(".wiki h1", "Trip");
  await click("#header [aria-label='What to do with it']");
  await click(".menu .item", "Delete");
  await has(".dialog", "Delete Trip? Its text and all its versions go, and cannot be brought back. The page inside it goes one level up");
  await click(".dialog button", "Delete");
  await until(() => !guri.exists("wiki/trip") && guri.exists("wiki/food"), "it is deleted");
  await click("#left .row .open", "Food");
  await has(".wiki h1", "Food");
  expect(await value('document.querySelector("#header h1").textContent')).toBe("Wiki/Food");
  expect(errors).toEqual([]);
});
