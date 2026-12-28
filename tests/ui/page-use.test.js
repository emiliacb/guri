/** Faults that were found by using the wiki for a long while. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway } from "../setup.js";

const guri = createGateway();
const { click, close, errors, has, login, open, unfold, value } = createBrowser(guri);
const person = { person: "emilia" };
/** Opens a page that says a text. */
const opens = async (name, text) => {
  await guri.call("POST /wiki/pages", { name, text }, person);
  const title = name[0].toUpperCase() + name.slice(1);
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
