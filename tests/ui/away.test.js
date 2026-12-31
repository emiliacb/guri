/** A screen while there is no gateway, and the window of the program of other code. */
import { afterAll, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { WAITS } from "../../src/ui.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const before = [...WAITS];
afterAll(() => WAITS.splice(0, WAITS.length, ...before));

test("the window keeps what it has while there is no gateway, offers to retry, and goes on alone with what was written", async () => {
  WAITS.splice(0, WAITS.length, 20, 20, 20, 60_000);
  const guri = createGateway();
  const port = guri.config.server.listen;
  const desktop = createDesktop(guri);
  await desktop.open();
  await desktop.login();
  await desktop.sees("terminal");
  await guri.close();
  await desktop.sees("Connecting again…");
  await desktop.sees("guri on this computer does not answer");
  await desktop.sees("terminal");
  await desktop.write("half a message");
  await desktop.key("enter");
  expect(desktop.text("draft")).toBe("half a message");
  expect(desktop.shown()).not.toContain("guri gateway");
  const { serve } = await import("../../src/server.js");
  guri.close = serve(guri);
  expect(guri.config.server.listen).toBe(port);
  await desktop.press("Retry");
  await until(() => !desktop.shown().includes("does not answer"), () => desktop.shown());
  expect(desktop.text("draft")).toBe("half a message");
  desktop.stop();
  await guri.close();
}, 20_000);

test("the window says at once that the network went, and stops saying it when it is back", async () => {
  const guri = createGateway();
  using proxy = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 0, async fetch(request) {
    const { pathname, search } = new URL(request.url);
    return fetch(guri.url + pathname + search, { method: request.method, headers: { ...Object.fromEntries(request.headers), host: new URL(guri.url).host }, body: request.method === "GET" ? undefined : await request.text(), decompress: false });
  } });
  const desktop = createDesktop(guri);
  await desktop.open({ url: `http://guri.localhost:${proxy.port}` }); // it is this computer, but its name does not say so
  await desktop.login();
  await desktop.sees("terminal");
  let onLine = false;
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => onLine });
  try {
    dispatchEvent(new Event("offline"));
    await desktop.sees("You have no internet connection");
    onLine = true;
    dispatchEvent(new Event("online"));
    await until(() => !desktop.shown().includes("internet"), () => desktop.shown());
  } finally { delete navigator.onLine; }
  desktop.stop();
  await guri.close();
}, 20_000);

test("the terminal keeps the screen while the gateway is away, and starts again with what changed, in the same place with the draft", async () => {
  const guri = createGateway();
  guri.create("sales", "emilia");
  const terminal = createTerminal(guri);
  const { serve } = await import("../../src/server.js");
  await terminal.open();
  await terminal.press("#sales\r");
  await terminal.press("half a message");
  await guri.close();
  await terminal.sees("Connecting again…");
  const shared = join(terminal.code, "src", "client.js");
  writeFileSync(shared, readFileSync(shared, "utf8").replace("Connecting again…", "Still away…"));
  await Bun.sleep(1_200); // the next try of its own is two seconds after the one that has just failed
  expect(terminal.seen()).not.toContain("Still away…");
  guri.close = serve(guri);
  await terminal.press("\x12");
  await until(() => !terminal.seen().includes("Connecting again"), () => terminal.seen(), 900);
  await until(() => terminal.output.split("\x1b[?1049h").length > 2, "it opens the screen again, once it has a gateway");
  await guri.close();
  await terminal.sees("Still away…");
  expect(terminal.seen()).toContain("half a message");
  expect(terminal.seen()).toContain("#sales");
  terminal.screen.kill();
}, 30_000);

test("a program of another version only says that it updates, and another one takes its place with the draft", async () => {
  const guri = createGateway();
  const desktop = createDesktop(guri);
  await desktop.open();
  await desktop.login();
  await desktop.sees("terminal");
  await desktop.write("half a message");
  desktop.stop();
  const old = desktop.state.window;
  let closed = false;
  Object.assign(old, { speaks: 0, close: () => { closed = true; } });
  const said = [];
  desktop.build = () => said.push(desktop.shown().includes("Updating guri…"));
  await desktop.open();
  expect(said).toEqual([true]);
  expect(closed).toBe(true);
  expect(desktop.state.window).not.toBe(old);
  await desktop.sees("terminal");
  await until(() => desktop.text("draft") === "half a message", () => desktop.text("draft"));
  desktop.stop();
  await guri.close();
}, 20_000);
