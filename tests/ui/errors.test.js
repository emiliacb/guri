/** What breaks in the page, from there to the settings of the owner. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { close, click, has, login, open, value } = createBrowser(guri);
beforeAll(async () => {
  await open();
  await login();
}, 60_000);
afterAll(close);

test("what nobody catches in the page is in Errors, without what was written, until it is forgotten", async () => {
  await value('void setTimeout(function draw() { const it = "hola"; it(); })');
  await value('void Promise.reject(new Error("nobody waits for this"))');
  await until(() => guri.errors.all().length === 2);
  expect(guri.errors.all().map(({ name, path, agent }) => [name, path, agent]).sort()).toEqual([["Error", "the page", "emilia"], ["TypeError", "the page", "emilia"]]);
  await value('location.hash = "#settings/errors"');
  await has(".settings, main, body", "it is not a function");
  await click("button", "Forget all");
  await click("dialog button", "Forget all");
  await until(() => !guri.errors.all().length);
});
