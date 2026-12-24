/** Where to go and what to do with a row, in the two screens. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const terminal = createTerminal(guri);
const field = () => browser.value('document.querySelector("#field").value');
const said = () => browser.value('document.querySelector("#status").innerText');

beforeAll(async () => {
  for (const path of ["sales", "terminal/trip"]) guri.create(path, "emilia");
  await Promise.all([terminal.open(), browser.open().then(browser.login)]);
}, 30_000);
afterAll(async () => {
  terminal.screen.kill();
  await browser.close();
});

test("in the browser a place that is written is created, also with spaces", async () => {
  await browser.write("#terminal/'new trip'");
  await browser.opens("#terminal/new trip");
  await browser.write("#terminal/'other");
  await until(async () => (await said()).includes("a quote is not closed"), "the error");
  expect(await field()).toBe("#terminal/'other");
  await browser.value('document.querySelector("#field").value = ""');
  await browser.write("#nothing/x");
  await until(async () => (await said()).includes("there is no channel #nothing"), "the other error");
  await browser.write("#terminal");
  await browser.opens("#terminal");
});

test("in the terminal too", async () => {
  await terminal.press("#'my sales'\r");
  await until(() => guri.exists("my sales"));
  await until(() => terminal.shown().split("\n").at(-1).includes("#my sales"));
  await terminal.press("#sales/'new");
  await terminal.press("\r");
  await terminal.sees("a quote is not closed");
  await terminal.sees("#sales/'new");
  await terminal.press("\x05\x15", "#terminal/'n");
  await terminal.sees("#terminal/new trip");
  await terminal.press("\t");
  await terminal.sees("#terminal/'new trip'");
  await terminal.press("\r", "@nobody\r");
  await terminal.sees("there is nobody called nobody");
  expect(terminal.shown().split("\n").at(-1)).toContain("#terminal/new trip");
});
