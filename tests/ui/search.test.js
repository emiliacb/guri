/** Search with its operators, in the browser. */
import { afterAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, unfold, value, click, login, open, press, has, gone, still, close, errors } = createBrowser(guri);
afterAll(async () => { await close(); guri.close(); });

const pieces = () => value('[...document.querySelectorAll(".places .piece")].map((one) => one.textContent)');
const written = () => value('document.querySelector(".places input").value');
const found = () => value('[...document.querySelectorAll(".places .option")].map((one) => one.textContent)');
const type = (text) => cdp("Input.insertText", { text });

test("the button and the field say Search, and what is not found says so and can be created", async () => {
  await open();
  await login();
  expect(await value('(({ placeholder, ariaLabel }) => [placeholder, ariaLabel])(document.querySelector("#header .find input"))')).toEqual(["Search…", "Search"]);
  await click("#header .find");
  await has(".places input");
  await type("zzz");
  await has(".places", "No results");
  await has(".places .option", "Create #zzz");
  await press("Escape");
  await gone(".places input");
});

test("an operator becomes a piece that can be removed, and the wiki is searched while it is open", async () => {
  guri.create("sales", "emilia");
  guri.dispatch({ channel: guri.channelId("sales"), author: "emilia", content: { text: "the museums of Lisbon" } });
  await guri.call("POST /wiki/pages", { name: "museums", text: "where to go" }, { person: "emilia" });
  await click("#header .find");
  await has(".places input");
  await type("@from:@emilia museums");
  await until(async () => (await found()).some((one) => one.includes("the museums of Lisbon")), "it is found");
  expect([await pieces(), await written()]).toEqual([["from:@Emilia"], "museums"]);
  expect(await value('[...document.querySelectorAll(".places mark")].map((one) => one.textContent)')).toEqual(["museums"]);
  await click(".places .piece");
  await gone(".places .piece");
  await until(async () => (await found()).some((one) => one.startsWith("Museums")), "everything is searched again");
  expect(await written()).toBe("museums");
  await press("Escape");
  await gone(".places input");

  await click("#left .view-link", "Wiki");
  await unfold("Wiki");
  await click("#left .row .open", "Museums");
  await still();
  await click("#header .find");
  await has(".places .piece");
  expect([await pieces(), await written()]).toEqual([["in:wiki"], ""]);
  await until(async () => (await found()).some((one) => one.startsWith("Museums")), "the pages are there");
  await press("Backspace");
  await gone(".places .piece");
  await type("fr");
  await until(async () => (await found()).includes("from:who wrote it"), "it is offered");
  await press("Tab");
  await until(async () => await written() === "from:", "Tab completes the name");
  await has(".places .option", "from:@Emilia");
  await press("Tab");
  await has(".places .piece", "from:");
  expect(errors).toEqual([]);
});
