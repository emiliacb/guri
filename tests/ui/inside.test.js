/** What a channel has inside, in the sidebar of the page, of the terminal and of the window: what is seen of it, Show all, the search there and the way back. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { addChats, createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const page = createBrowser(guri);
const terminal = createTerminal(guri);
const desktop = createDesktop(guri);
const COUNT = 60;

setDefaultTimeout(20_000);
beforeAll(async () => {
  addChats(guri, { "sales/old prices": { agent: "guri", state: "archived", step: "", since: 1 } });
  for (const name of ["sales", "sales/old prices", ...Array.from({ length: COUNT }, (_, i) => `sales/n${i}`)]) guri.create(name, "emilia");
  for (let i = COUNT - 1; i >= 0; i--) {
    await Bun.sleep(1);
    guri.dispatch({ channel: guri.channelId(`sales/n${i}`), author: "emilia", content: { text: "hello" } });
  }
  await terminal.open();
  await page.open();
  await page.login();
  await desktop.open();
  await desktop.login();
}, 30_000);
afterAll(async () => {
  terminal.screen.kill();
  desktop.stop();
  await page.close();
});

const FIVE = ["n0", "n1", "n2", "n3", "n4"];
const writes = (text) => guri.dispatch({ channel: guri.channelId("guri/emilia"), author: "guri", content: { text } });
const sees = () => guri.attention.see("emilia", guri.channelId("guri/emilia"), guri.lastId());

test("in the page", async () => {
  const names = () => page.value('[...document.querySelectorAll("#left .list .nested")].map((one) => one.firstChild.textContent)');
  await page.click("#left .channel .open", "sales");
  await until(async () => (await names()).join() === [...FIVE, `Show all${COUNT}`].join());
  await page.click("#left .all .open");
  await page.has("#left .root", "sales");
  expect(await page.value('document.querySelector("#left .list").textContent')).not.toContain("Direct messages");
  expect(await page.value('document.querySelector("#left .links").checkVisibility()')).toBe(true);
  expect((await names()).length).toBe(50);
  await page.value('document.querySelector("#left .list").scrollTop = 99999');
  await until(async () => (await names()).length === COUNT, "more of them come");

  expect(await page.value('document.querySelector("#left .back .news").hidden')).toBe(true);
  writes("one");
  await until(() => page.value('!document.querySelector("#left .back .news").hidden'), "something new outside");
  sees();
  await page.click("#left .archive .open", "Archived");
  await page.has("#left .archive .channel", "old prices");
  await page.click('#left [aria-label="Search inside"]');
  await page.has(".dialog", "Search in #sales");
  await page.cdp("Input.insertText", { text: "old" });
  await until(async () => await page.value('document.querySelectorAll(".dialog .option").length') === 1);
  await page.press("Enter", "\r");
  await page.opens("#sales/old prices");
  await page.click("#left .back");
  await page.has("#left .plain", "Direct messages");
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 1200, height: 2400, deviceScaleFactor: 1, mobile: false });
  await page.click("#left .all .open");
  await until(async () => (await names()).length === COUNT, "more of them come when all the first ones fit");
  expect(page.errors).toEqual([]);
});

test("in the terminal, with the mouse and with the keys", async () => {
  const wheel = `\x1b[<65;5;12M`;
  await terminal.click("sales");
  await terminal.sees("Show all");
  expect(terminal.listed()).toEqual(expect.arrayContaining(FIVE));
  expect(terminal.listed()).not.toContain("n5");
  await terminal.click("Show all");
  await terminal.sees("‹");
  await until(async () => { await terminal.press(wheel); return terminal.listed().includes(`n${COUNT - 1}`); }, "the wheel gets to the last one", 10_000);
  await until(async () => { await terminal.press(wheel); return terminal.listed().includes("Direct messages"); }, "it is another part, so it stays", 10_000);
  expect(terminal.listed()).toContain("▸ Archived        1");
  writes("two");
  await until(() => /@guri +●/.test(terminal.shown()), "something new in the other part");
  sees();
  await terminal.click("⌕ +");
  await terminal.sees("Search in #sales");
  await terminal.press("n42");
  await terminal.press("\r");
  await terminal.sees("#sales/n42");
  await terminal.click("‹");
  await terminal.sees("Direct messages");
  expect(terminal.listed()).toContain("n42"); // the open one is always seen
});

test("in the window", async () => {
  const id = guri.channelId("sales");
  const keys = () => desktop.nodes().map(({ key }) => key).filter(Boolean);
  await desktop.press(`row ${id}`);
  await until(() => keys().includes(`row all ${id}`));
  await desktop.press(`row all ${id}`);
  await until(() => keys().includes(`root ${id}`));
  expect(keys()).not.toContain("section direct");
  expect(keys()).not.toContain(`row ${guri.channelId("sales/n59")}`);
  await desktop.hear({ act: ["grow"], far: false });
  await until(() => keys().includes(`row ${guri.channelId("sales/n59")}`));
  await desktop.press("search inside");
  await desktop.sees("Search in #sales");
});
