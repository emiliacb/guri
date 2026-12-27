/** The one button of a page, which writes it and goes back to reading it. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway } from "../setup.js";

const guri = createGateway();
const { click, close, errors, gone, has, login, open, press, value } = createBrowser(guri);

beforeAll(async () => {
  await guri.call("POST /wiki/pages", { name: "prices", text: "Bread and oil" }, { person: "emilia" });
  await open();
  await login();
}, 30_000);
afterAll(close);

test("a page has one button to write it and to read it again, and the ways to see it are with its options", async () => {
  await click(".view-link", "Wiki");
  await click("#left .links .row .open", "Prices");
  await has(".wiki h1", "Prices");
  await has(".mode", "Edit");
  await click(".mode");
  await has(".part.writable .rubric");
  await has(".mode", "Done");
  await click("#header .more");
  expect(await value('[...document.querySelectorAll(".menu .item[aria-checked=true]")].map((one) => one.textContent).join()')).toContain("Live preview");
  await press("Escape");
  await gone(".menu");
  await click(".mode");
  await has(".mode", "Edit");
  await gone(".part.writable");
  expect(errors).toEqual([]);
});
