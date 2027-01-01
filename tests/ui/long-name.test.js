/** A full name has no limit, so each screen cuts a long one in the place where it is drawn. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { findProgram } from "../../plugins/desktop/window.js";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const desktop = createDesktop(guri, undefined, ["1000", "700"]);
const terminal = createTerminal(guri);
const LONG = "<b>Ana</b> Rivers ".repeat(30).trim();
let channel;

setDefaultTimeout(60_000);
beforeAll(async () => {
  channel = guri.create("sales", "emilia");
  await guri.call("PATCH /agents/:name", { name: "emilia", fullname: LONG }, { person: "emilia" });
  guri.dispatch({ channel, author: "emilia", content: { text: "the first price", quiet: true } });
});
afterAll(async () => {
  desktop.stop?.();
  terminal.screen?.kill();
  await browser.close();
});

test("in the page, as the text that it is", async () => {
  await browser.open();
  await browser.login();
  await browser.click("#left .channel .open", "sales");
  await browser.has("#thread .who b", LONG);
  const isInOneLine = () => browser.value('(() => { const [who, name, time] = [".who", ".who b", ".who time"].map((one) => document.querySelector("#thread " + one).getBoundingClientRect()); return name.height < 30 && time.right <= who.right && time.top < name.bottom; })()');
  expect(await isInOneLine()).toBe(true);
  await browser.cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await browser.still();
  expect(await isInOneLine()).toBe(true);
  expect(browser.errors).toEqual([]);
});

test.skipIf(!findProgram())("in the window, also in Team", async () => {
  await desktop.open();
  await desktop.login();
  await desktop.press(`row ${channel}`);
  await desktop.sees("the first price");
  const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
  const ends = async (label) => all((await desktop.ask({ tree: true })).tree).filter(({ name }) => name === label).map(({ bounds: [x, , w] }) => x + w);
  const names = await ends(`Profile of ${LONG}`);
  expect(names.length).toBeGreaterThan(0);
  expect(Math.max(...names)).toBeLessThan(1000);
  await desktop.press("Settings");
  await desktop.press("Team");
  await desktop.sees("Invite somebody");
  expect(all((await desktop.ask({ tree: true })).tree).filter(({ bounds: [x, , w] }) => x + w > 1000)).toEqual([]);
});

test("in the terminal", async () => {
  await terminal.open();
  await terminal.press("#sales\r");
  await terminal.sees("the first price");
  const row = terminal.seen().split("\n").find((one) => /│ ?<b>Ana<\/b> Rivers <b>/.test(one)); // the space is of the prompt of who runs this
  expect([row.includes("…"), Bun.stringWidth(row) <= 160]).toEqual([true, true]);
});
