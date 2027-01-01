/** A channel and a page with others inside open and fold the same in the phone, in the window and in the terminal. */
import { afterAll, beforeAll, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, listView, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri, ["--disable-frame-rate-limit", "--disable-gpu-vsync"]); // each touch waits for a frame
const desktop = createDesktop(guri);
const terminal = createTerminal(guri);
const ROWS = [["sales", "north", "Channels"], ["Trips", "Lisbon", "Direct messages"]];

setDefaultTimeout(20_000);
beforeAll(async () => {
  for (const path of ["sales", "sales/north"]) guri.create(path, "emilia");
  for (const [name, inside] of [["Trips"], ["Lisbon", "wiki/Trips"]]) await guri.call("POST /wiki/pages", { name, inside }, { person: "emilia" });
  await listView(guri);
});
afterAll(async () => {
  desktop.stop?.();
  terminal.screen?.kill();
  await browser.close();
});

test("in the phone, where a tap also takes the drawer away", async () => {
  const { cdp, gone, has, login, open, opens, tap, value } = browser;
  await open();
  await login();
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });
  await tap("#left .channel .open", "terminal"); // the list is on the page of the start, and a drawer over a channel
  await opens("#terminal");
  await gone("#left");
  for (const [name, inside] of ROWS) for (const is of [false, true, false, true]) {
    await tap('#header [aria-label="Show the left sidebar"]');
    await until(() => value('Math.round(document.getElementById("left").getBoundingClientRect().left) === 0'), "the drawer is in its place");
    await (is ? has : gone)("#left .nested .open", inside);
    await tap("#left .channel .open", name);
    await opens(name);
    await gone("#left");
  }
});

test("in the window", async () => {
  await desktop.open();
  await desktop.login();
  const idOf = (path) => guri.channelId(path);
  const isThere = (path) => desktop.nodes().some(({ key }) => key === `row ${idOf(path)}`);
  for (const [path, inside] of [["sales", "sales/north"], ["wiki/Trips", "wiki/Trips/Lisbon"]]) for (const is of [true, false, true]) {
    await desktop.press(`row ${idOf(path)}`);
    await until(() => isThere(inside) === is, `${inside} is ${is ? "" : "not "}seen`);
  }
});

test("in the terminal", async () => {
  await terminal.open();
  for (const [name, inside, after] of ROWS) for (const is of [true, false, true]) {
    await terminal.click(name, { after });
    await until(() => terminal.listed().includes(inside) === is, terminal.seen);
  }
});
