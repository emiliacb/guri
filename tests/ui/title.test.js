/** The name over the conversation, in the three screens: a click on another part goes there, and on the last one writes another name. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { ESCAPE, createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const terminal = createTerminal(guri);
const desktop = createDesktop(guri);
const { click, errors, gone, has, mouse, press, value, write } = browser;
const exists = (path) => until(() => guri.exists(path), `there is a ${path}`);
const last = () => value('document.querySelector("#header h1 .last .said")?.textContent');
const reads = (text) => until(async () => await last() === text, `the header says ${text}`);
const retype = async (text) => {
  await click("#header button.last");
  await has("#header h1 input");
  await browser.cdp("Input.insertText", { text });
};
const enter = () => press("Enter", "\r");

beforeAll(async () => {
  for (const path of ["sales", "trips", "trips/north", "wiki", "wiki/old name", "wiki/notes"]) guri.create(path, "emilia");
  guri.join("@guri", "emilia");
  await terminal.open(); // one after the other: the gateway makes a second login of the same person wait while the first one is checked
  await browser.open();
  await browser.login();
  await desktop.open();
  await desktop.login();
  await desktop.isHome();
}, 60_000);
afterAll(async () => {
  terminal.screen.kill();
  desktop.close();
  await desktop.stop();
  await browser.close();
});

test("in the browser the name is written in its place: Enter and a click outside save it, and Escape does not", async () => {
  await write("#trips/north");
  await reads("north");
  const left = () => value('Math.round(document.querySelector("#header h1 .last .said, #header h1 .last input").getBoundingClientRect().left)');
  const wide = () => value('document.querySelector("#header h1 .last").offsetWidth');
  const [before, width] = [await left(), await wide()];
  await click("#header button.last");
  await has("#header h1 input");
  expect(await left()).toBe(before);
  expect(Math.abs(await wide() - width)).toBeLessThan(3);
  await browser.cdp("Input.insertText", { text: "never" });
  await press("Escape");
  await gone("#header h1 input");
  await reads("north");
  await retype("south");
  await enter();
  await reads("south");
  await retype("east");
  await click("#thread");
  await reads("east");
  await retype("west");
  await click("#left .channel .open", "sales");
  await reads("sales");
  await exists("trips/west");
  await value('document.querySelector("#field").focus()');
  await write("#trips/west");
  await reads("west");
  await retype("north");
  await click("#header .up", "trips"); // the click is not lost with the field
  await reads("trips");
  await exists("trips/north");
  expect([guri.exists("trips/never"), errors]).toEqual([false, []]);
});

test("in the browser the open field stays as it is while somebody else changes the name", async () => {
  await write("#sales");
  await reads("sales");
  await retype("half");
  await value('window.field = document.activeElement');
  await guri.call("PATCH /channels/:channel", { channel: "sales", name: "shop" }, { person: "emilia" });
  await until(() => value('document.title === "#shop · guri"'), "the header has the other name");
  expect(await value('[document.activeElement === window.field, window.field.isConnected, window.field.value]')).toEqual([true, true, "half"]);
  expect([guri.exists("shop"), guri.exists("half")]).toEqual([true, false]);
  await press("Escape");
  await reads("shop");
  await guri.call("PATCH /channels/:channel", { channel: "shop", name: "sales" }, { person: "emilia" });
  await reads("sales");
});

test("in the browser the name of a person or an agent is not a button", async () => {
  await write("@guri");
  await reads("guri");
  expect(await value('document.querySelector("#header h1 button")')).toBeNull();
});

test("in the browser a page gets another name in lowercase, and the same one in other letters asks for nothing", async () => {
  await write("#wiki/'old name'");
  await reads("Old name");
  await retype("OLD NAME");
  await enter();
  await gone("#header h1 input");
  expect(await value('document.querySelector(".toasts").innerText')).toBe("");
  await retype("New Name");
  await enter();
  await reads("New name");
  await exists("wiki/new name");
});

test("in the window the name is written in its place, and doing something else saves it", async () => {
  await desktop.hear({ act: ["go", guri.channelId("sales")] });
  await desktop.press("Rename #sales");
  expect([desktop.focus(), desktop.text()]).toEqual(["small name", "sales"]);
  await desktop.hear({ typed: "small name", text: "shop", before: 4, n: 1 });
  await desktop.key("enter");
  await exists("shop");
  await desktop.press("Rename #shop");
  await desktop.hear({ typed: "small name", text: "market", before: 6, n: 1 });
  await desktop.press("Hide the left sidebar");
  await exists("market");
  await desktop.press("Show the left sidebar");
});

test("in the terminal a click on the name writes another one there", async () => {
  await terminal.press("#trips/north\r");
  await terminal.sees("north …");
  await terminal.click("north");
  await terminal.sees("Enter renames it");
  await terminal.press(ESCAPE);
  await until(() => !terminal.shown().includes("Enter renames it"));
  await terminal.click("north");
  await terminal.sees("Enter renames it");
  await terminal.press("coast\r");
  await exists("trips/coast");
  await terminal.sees("coast …");
  await terminal.click("coast", { after: "◧" });
  await terminal.sees("Enter renames it");
  await terminal.press("bay");
  await terminal.click("No chats");
  await exists("trips/bay");
  await terminal.sees("bay …");
  await terminal.press("\x0f");
  await terminal.sees("Rename");
  await terminal.click("Rename");
  await terminal.sees("Enter renames it");
  expect(terminal.seen().split("\n")[0]).toContain("#trips/bay    ");
  await terminal.press("gulf\r");
  await exists("trips/gulf");
});

test("two clicks on the title of a page that is read give it another name, in the terminal and in the window", async () => {
  await terminal.press("#wiki/notes\r");
  await terminal.sees("Notes");
  await terminal.click("Notes", { after: "◧" });
  await terminal.sees("Enter renames it");
  await terminal.press(ESCAPE);
  await desktop.hear({ act: ["go", guri.channelId("wiki/notes")] });
  await desktop.press("Rename this page");
  expect(desktop.focus()).not.toBe("small name");
  await desktop.press("Rename this page");
  await until(() => desktop.focus() === "small name");
  await desktop.key("escape");
});

test("on a phone two taps on the title of a page write another one there, and the first page says that it keeps it", async () => {
  await browser.cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await browser.cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 1, mobile: true });
  const twoTaps = async () => {
    await has(".wiki header h1");
    await browser.still();
    const { x, y } = await value('(({ x, y, height }) => ({ x: x + 10, y: y + height / 2 }))(document.querySelector(".wiki header h1").getBoundingClientRect())');
    for (const type of ["touchStart", "touchEnd", "touchStart", "touchEnd"]) await browser.cdp("Input.dispatchTouchEvent", { type, touchPoints: type === "touchStart" ? [{ x, y }] : [] });
  };
  await value('location.hash = "#/channels/wiki/notes"'); // on a phone Enter does not send
  await reads("Notes");
  await twoTaps();
  await has(".wiki header h1[contenteditable]");
  await browser.cdp("Input.insertText", { text: "Ideas" });
  await enter();
  await exists("wiki/ideas");
  await value('location.hash = "#/channels/wiki"');
  await has(".wiki header h1", "Wiki");
  await twoTaps();
  await has(".wiki header h1[contenteditable]");
  await browser.cdp("Input.insertText", { text: "Start" });
  await enter();
  await has(".wiki header h1", "Start");
  expect(errors).toEqual([]);
});
