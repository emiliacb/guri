/** The field for the name of the first page of a wiki, where there is no room for the sidebar that it goes in. */
import { afterAll, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri, ["--disable-frame-rate-limit", "--disable-gpu-vsync"]); // each touch waits for a frame
const terminal = createTerminal(guri);

guri.create("sales", "emilia");
setDefaultTimeout(20_000);
afterAll(async () => {
  terminal.screen?.kill();
  await browser.close();
});

test("in a narrow terminal", async () => {
  await terminal.open();
  await terminal.click("Wiki");
  await terminal.sees("new page");
  terminal.rows.clear();
  terminal.screen.terminal.resize(50, 24);
  await terminal.sees("new page");
  await terminal.click("new page");
  await terminal.press("Trips");
  await until(() => terminal.seen().includes("Trips"), terminal.seen);
  await terminal.press("\r");
  await terminal.sees("Wiki/Trips");
  await guri.call("DELETE /wiki/pages", { channel: guri.channelId("wiki/Trips") }, { person: "emilia" });
});

test("in a phone", async () => {
  const { cdp, has, login, open, tap, value, write } = browser;
  await open();
  await login();
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });
  await browser.gone("#left");
  await tap('#header [aria-label="Show the left sidebar"]');
  await until(() => value('Math.round(document.getElementById("left").getBoundingClientRect().left) === 0'), "the drawer is in its place");
  await tap(".go-views");
  await tap(".sheet .item", "Wiki");
  await tap(".stop.button", "New page");
  await until(() => value('document.activeElement.matches(".small") && document.activeElement.checkVisibility()'), "the field of its name");
  await write("Food");
  await has(".wiki h1", "Food");
});
