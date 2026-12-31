/** What breaks in a screen, from there to the settings of the owner. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { createBrowser } from "../browser.js";
import { connect } from "../../src/client.js";
import { createDesktop } from "../desktop.js";
import { PASSWORD, addPlugin, createData, createGateway, until } from "../setup.js";

const dir = createData();
addPlugin(dir, "odd", 'export const no = () => { throw new Error("nobody takes it"); };', { "GET /odd/no": { function: "no", by: "guest", help: "for the tests" } });
const guri = createGateway(dir);
const { close, click, has, login, open, value } = createBrowser(guri);
setDefaultTimeout(60_000);
beforeAll(async () => {
  await open();
  await login();
}, 60_000);
afterAll(close);

test("what nobody catches in the page is in Errors, until it is forgotten", async () => {
  await value('void setTimeout(function draw() { const it = {}; it.chat.title; })');
  await value('void Promise.reject(new Error("nobody waits for this"))');
  await until(() => guri.errors.all().length === 2);
  expect(guri.errors.all().map(({ name, text, path, agent }) => [name, text, path, agent]).sort()).toEqual([["Error", "", "the page", "emilia"], ["TypeError", expect.stringContaining("title"), "the page", "emilia"]]);
  await value('location.hash = "#/settings/errors"');
  await has("main, dialog, body", "TypeError: ");
  await click("button", "Forget all");
  await click(".dialog button", "Forget all");
  await until(() => !guri.errors.all().length);
});

test("an error of a plugin is not one of the connection", async () => {
  const screen = connect({ unix: join(guri.dir, "guri.sock") });
  await screen.call("POST /sessions", { name: "emilia", password: PASSWORD });
  const error = await screen.call("GET /odd/no").catch((failed) => failed);
  expect([error.message, error.status, Boolean(error.away)]).toEqual(["nobody takes it", 500, false]);
});

test("an event that a screen cannot take is said, and the ones after it arrive", async () => {
  const [said, came] = [[], []];
  const screen = connect({ unix: join(guri.dir, "guri.sock"), failed: (where, { message }) => said.push([where, message]) });
  await screen.call("POST /sessions", { name: "ana", password: PASSWORD });
  const { cut } = await screen.listen((event) => {
    if (event === "hello") throw new Error("a bug");
    came.push(event);
  });
  await until(() => came.includes("ready"));
  expect(said).toEqual([["an event of the gateway", "a bug"]]);
  screen.close();
  await cut;
});

test("a window that breaks opens again once, with what was half written", async () => {
  const desktop = createDesktop(guri);
  const left = [];
  Object.assign(desktop, { left: (code) => left.push(code), async reopen() { desktop.stop(); await desktop.open(); } });
  await desktop.open();
  await desktop.login();
  await desktop.sees("terminal");
  await desktop.write("half a message");
  const old = desktop.state.window;
  desktop.state.since -= 10_000;
  old.onEnd(139);
  await until(() => desktop.state.window && desktop.state.window !== old);
  await desktop.sees("it closed by itself, and it was opened again");
  await until(() => desktop.text("draft") === "half a message", () => desktop.text("draft"));
  await until(() => guri.errors.all().some(({ path }) => path === "the window"));
  expect(left).toEqual([]);
  desktop.state.since -= 10_000;
  desktop.state.window.onEnd(139);
  expect(left).toEqual([139]);
  desktop.stop();
});
