/** The screen where no conversation is open, in the page, in the window and in the terminal: the last ones, and a message that has no place yet. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { DOWN, ESCAPE, createTerminal } from "../terminal.js";

const LONG = "a-name-that-is-as-long-as-the-longest-one-that-somebody-writes-x";
const guri = createGateway();
const browser = createBrowser(guri);
const desktop = createDesktop(guri);
const terminal = createTerminal(guri);
const { cdp, click, gone, has, isHome, opens, place, press, value } = browser;
const type = (text) => cdp("Input.insertText", { text });
const field = () => value('document.querySelector("#field").value');
const times = (text, channel) => guri.find("c.id = ?", guri.channelId(channel)).filter(({ content }) => content.text === text).length;
const arrives = (text, channel) => until(() => times(text, channel) === 1, () => `${text} is ${times(text, channel)} times in ${channel}`);
const say = (text, channel, author) => guri.dispatch({ channel: guri.channelId(channel), author, content: { text } });
/** Leaves the conversation that is open. */
async function leave() {
  for (let i = 0; i < 2; i++) { await Bun.sleep(150); await press("Backspace"); }
  await until(isHome, "no conversation is open");
}
const topOf = (selector) => value(`document.querySelector("${selector}").getBoundingClientRect().top`);

beforeAll(async () => {
  for (const name of ["sales", LONG, "x"]) guri.create(name, "emilia");
  await terminal.open(); // one after the other: the gateway makes a second login of the same person wait while the first one is checked
  await browser.open();
  await browser.login();
  await desktop.open();
  await desktop.login();
  await desktop.isHome();
}, 40_000);
afterAll(async () => {
  terminal.screen.kill();
  desktop.stop();
  await browser.close();
});

test("without conversations there is only the field, and a group that arrives has its own place and moves nothing", async () => {
  await gone("#recent section");
  const before = await topOf("#box");
  guri.join("@ana", "emilia");
  say("only for you", guri.channelPath(guri.enter("@ana", "emilia")), "ana");
  await has("#recent .said", "only for you");
  const { left, width } = await value('(({ left, width }) => ({ left, width }))(document.querySelector("#recent section:not([hidden])").getBoundingClientRect())');
  expect(await value('document.querySelectorAll("#recent section:not([hidden])").length')).toBe(1);
  expect(left).toBeGreaterThan(await value('document.querySelector("#box").getBoundingClientRect().left') + 290);
  say("word ".repeat(200), LONG, "emilia");
  say("[image 0123456789abcdef.jpg]", "x", "emilia");
  await has("#recent .said", "[image]");
  expect(await value('(({ left, width }) => ({ left, width }))(document.querySelector("#recent section:last-child").getBoundingClientRect())')).toEqual({ left, width });
  expect(await topOf("#box")).toBe(before);
  expect(await value('[...document.querySelectorAll(".talk")].every((one) => one.scrollWidth <= one.clientWidth && one.offsetHeight === 54)')).toBe(true);
});

test("in the page a message without a place is kept, the place says that it is missing, and the next Enter sends it once", async () => {
  await type("from the page");
  await press("Enter", "\r");
  await has(".missing .option", "sales");
  const input = () => value('(({ ariaInvalid, ariaLabel, value }) => [ariaInvalid, ariaLabel, value])(document.activeElement)');
  expect(await input()).toEqual(["true", "A channel is missing", ""]);
  const { list, seek, at } = await value('(([list, seek, at]) => ({ list, seek, at }))([".missing .options", ".missing .seek", ".place"].map((one) => (({ top, bottom, left, width }) => ({ top, bottom, left, width }))(document.querySelector(one).getBoundingClientRect())))');
  expect([Math.round(seek.top), Math.round(seek.left), list.bottom < seek.top, list.width]).toEqual([Math.round(at.top), Math.round(at.left), true, 260]); // the name is what is written in, with the options over it
  await press("Escape");
  await gone(".missing");
  expect([await value("document.activeElement.id"), await field(), await place()]).toEqual(["field", "from the page", "#"]);
  await click("#box .send");
  await has(".missing .option", "sales");
  await type("sal");
  await press("Enter", "\r");
  await gone(".missing");
  await until(async () => await place() === "#sales", "the place is chosen");
  expect([await isHome(), await value("document.activeElement.id"), await field(), times("from the page", "sales")]).toEqual([true, "field", "from the page", 0]);
  await press("Enter", "\r");
  await opens("#sales");
  await arrives("from the page", "sales");
  expect(await field()).toBe("");
});

test("in the page the place can be a new channel, the search still opens what it finds, and so do the last ones", async () => {
  await leave();
  expect(await place()).toBe("#");
  await click(".place");
  await has(".places:not(.missing) .option", "sales");
  await Bun.sleep(700); // longer than the hint waits
  expect(await value('document.querySelector(".tooltip")?.checkVisibility() ?? false')).toBe(false);
  expect(await value('document.querySelector(".places .options").getBoundingClientRect().bottom < document.querySelector(".place").getBoundingClientRect().top')).toBe(true);
  expect(await value("document.activeElement.ariaInvalid")).toBe(null);
  await type("made here");
  await has(".option", "Create #made here");
  await press("Enter", "\r");
  await until(async () => await place() === "#made here", "it is chosen");
  expect([await isHome(), guri.exists("made here")]).toEqual([true, true]);
  await click(".find");
  await has(".places .option", "sales");
  await type("sales");
  await press("Enter", "\r");
  await opens("#sales");
  await leave();
  await press("ArrowDown");
  await has("#recent .picked", "sales");
  await press("Enter", "\r");
  await opens("#sales");
  await leave();
  await click(".talk", LONG);
  await opens(`#${LONG}`);
});

test("on a phone the groups are one over the other, and big enough for a finger", async () => {
  await leave();
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });
  await until(async () => await topOf("#recent section:last-child") > await topOf("#recent section:first-child") + 100, "they are one over the other");
  await until(async () => await value("document.documentElement.scrollWidth") === 390, "the sidebars are closed, and the page is as wide as the phone");
  await type("hello");
  await press("Enter", "\r");
  await has(".missing .option", "sales");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 400, deviceScaleFactor: 2, mobile: true });
  const boxOf = (selector) => value(`(({ top, bottom }) => ({ top, bottom }))(document.querySelector("${selector}").getBoundingClientRect())`);
  await until(async () => (await boxOf(".missing")).top >= 0 && (await boxOf(".missing")).bottom <= 400, "with the keyboard the list still fits");
  await press("Escape");
  await gone(".missing");
  await value('document.querySelector("#field").select()');
  await press("Backspace");
  await cdp("Emulation.clearDeviceMetricsOverride");
});

test("in the window it is the same", async () => {
  const { focus, key, nodes, state: { app }, text, write } = desktop;
  for (const words of ["Channels", "Team", "only for you"]) await desktop.sees(words);
  await write("from the window");
  await desktop.press("send");
  await until(() => focus() === "find", "the place has the keys");
  expect(nodes().find((node) => node.key === "find").label).toBe("A channel is missing");
  expect(text("draft")).toBe("from the window");
  await key("escape");
  await until(() => focus() === "draft", "the text has them again");
  await key("enter");
  await until(() => focus() === "find", "the place has the keys");
  await write("sales");
  await key("enter");
  await until(() => focus() === "draft", "the text has them again");
  await desktop.isHome();
  expect([app.placeName(app.state.to), text("draft"), times("from the window", "sales")]).toEqual(["#sales", "from the window", 0]);
  await key("enter");
  await arrives("from the window", "sales");
  expect(app.placeName(app.state.channel)).toBe("#sales");
});

test("in the terminal too", async () => {
  await terminal.sees("only for you");
  await terminal.press("from the terminal\r");
  await terminal.sees("A channel is missing");
  expect([...terminal.rows.values()].some((row) => row.includes("\x1b[4;31m"))).toBe(true);
  await terminal.press(ESCAPE);
  await until(() => !terminal.shown().includes("A channel is missing"));
  await terminal.press("\r", "sales", "\r");
  await until(() => terminal.shown().split("\n").at(-1).includes("#sales"), terminal.shown);
  await terminal.sees("from the terminal");
  expect(times("from the terminal", "sales")).toBe(0);
  await terminal.press("\r");
  await arrives("from the terminal", "sales");
  for (let i = 0; i < 2; i++) { await Bun.sleep(150); await terminal.press("\x7f"); }
  await terminal.sees("Message…");
  await terminal.press(DOWN);
  await terminal.chooses("sales");
  await terminal.press("\r");
  await until(() => !terminal.shown().includes("Message…"));
  expect(terminal.shown().split("\n").at(-1)).toContain("#sales");
});

test("nothing failed in the page, or was stopped by its security policy", () => expect(browser.errors).toEqual([]));

test("in the page each conversation has its address, which opens it again, and without one it is the start screen", async () => {
  const at = () => value("location.hash");
  const goes = async (to) => { await value("window.old = true"); await value(`${to}; location.reload()`); await until(() => value('!window.old && document.readyState === "complete" && !document.querySelector("#door") && !(document.querySelector("#chat").hidden && document.querySelector("#page").hidden)'), "the page again"); };
  for (const name of ["#sales", "#terminal"]) {
    await click("#left .channel .open", name.slice(1));
    await opens(name);
  }
  expect(await at()).toBe("#/channels/terminal");
  await value("history.back()");
  await opens("#sales");
  await value("history.forward()");
  await opens("#terminal");
  await goes("0");
  await opens("#terminal");
  await goes('history.replaceState(null, "", location.pathname)');
  await until(isHome, "the start screen");
  guri.create("hers", "ana");
  for (const address of ["nothing", "hers", "%"]) {
    await goes(`location.hash = "/channels/${address}"`);
    await has(".toasts", "There is nothing at that address");
    expect([await isHome(), await at()]).toEqual([true, ""]);
  }
  const { id, channel } = guri.send("the plan", { channel: "sales", author: "emilia" });
  guri.quotes.thread("why this one", { channel, author: "emilia", quote: id });
  await click("#left .channel .open", "sales");
  await click("#left .nested .open", "why this one");
  await opens("#sales/why this one");
  expect(await at()).toBe("#/channels/sales/why%20this%20one");
  await goes("0");
  await opens("#sales/why this one");
  await value('location.hash = "/@ana"');
  await opens("@ana");
  await goes('location.hash = "/settings"');
  await click("#page .icon-button");
  await opens("@ana");
  await goes('location.hash = "/settings"');
  await goes('history.replaceState(null, "", location.pathname)');
  await until(isHome, "the start screen");
  await click("#left .channel .open", "ana");
  await opens("@ana");
  await click("#left .start");
  await until(isHome, "the start screen");
  await value("history.back()");
  await opens("@ana");
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "g", code: "KeyG", windowsVirtualKeyCode: 71, modifiers: 4 });
  await until(isHome, "the start screen");
  expect(browser.errors).toEqual([]);
});

test("the window and the terminal go to the start screen with the name of guri and with the keys", async () => {
  const row = guri.channelId("sales");
  for (const goHome of [() => desktop.press("home"), () => desktop.key("cmd+g")]) {
    await desktop.press(`row ${row}`);
    await until(() => desktop.said("title") === "#sales");
    await goHome();
    await until(() => desktop.said("title") === "guri");
    await desktop.isHome();
  }
  const isOpen = () => terminal.seen().split("\n").at(-1).includes("#sales");
  for (const goHome of [() => terminal.click("guri"), () => terminal.press("\x07")]) {
    await terminal.press("#sales\r");
    await until(isOpen);
    await goHome();
    await until(() => !isOpen());
  }
});
