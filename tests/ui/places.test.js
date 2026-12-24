/** Where to go and what to do with a row, in the two screens. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";
import { DOWN, ESCAPE, LEFT, createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const terminal = createTerminal(guri);
const field = () => browser.value('document.querySelector("#field").value');
const said = () => browser.value('document.querySelector(".places .problem:not([hidden])")?.innerText || document.querySelector(".toasts").innerText');

beforeAll(async () => {
  for (const path of ["sales", "terminal/trip"]) guri.create(path, "emilia");
  await terminal.open(); // one after the other: the gateway makes a second login of the same person wait while the first one is checked
  await browser.open();
  await browser.login();
}, 30_000);
afterAll(async () => {
  terminal.screen.kill();
  await browser.close();
});

test("while there is no channel, its place over the field is gray", async () => {
  const colors = () => browser.value('(({ color }) => [color, getComputedStyle(document.querySelector("#where")).color].join("|"))(getComputedStyle(document.querySelector("#where .place")))');
  const [text, quiet] = (await colors()).split("|");
  expect(text).toBe(quiet);
  await shot("label-none");
  expect(terminal.shown().split("\n").at(-1)).toContain("no channel");
  expect([...terminal.rows].sort(([a], [b]) => a - b).at(-1)[1]).toMatch(/\x1b\[(38;5;244|90)m ?no channel/);
  await browser.write("#terminal");
  await browser.opens("#terminal");
  expect((await colors()).split("|")[0]).not.toBe(text);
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

/** A picture of the page, with SHOTS as the folder. */
async function shot(name) {
  if (!process.env.SHOTS) return;
  for (const theme of ["light", "dark"]) {
    await browser.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
    await Bun.sleep(250);
    await Bun.write(`${process.env.SHOTS}/${name}-${theme}.png`, Buffer.from((await browser.cdp("Page.captureScreenshot")).data, "base64"));
  }
}
const small = () => browser.value('document.activeElement.matches(".small") ? document.activeElement.value : null');
const fieldHas = (text) => until(async () => await small() === text, () => `the small field has ${text}`);
const isClosed = () => until(() => browser.value('![...document.querySelectorAll(".small")].some((one) => one.offsetWidth) && document.activeElement.id === "field"'), "the small field is closed, and the input has the keys");
const names = () => guri.statuses().map(({ name }) => name);

/** The field for a new status, from the options of a row. */
async function newStatus(row) {
  await browser.clickOn("#left .channel .open", row, "right");
  await until(() => browser.value('Boolean(document.querySelector(".menu .item[data-highlighted], .menu .item"))'), "the menu");
  await Bun.sleep(200); // it is not moving anymore
  for (const key of ["ArrowDown", "ArrowDown", "ArrowRight"]) await browser.press(key);
  await until(() => browser.value('document.querySelector("ui-menu-sub-content .item")?.checkVisibility()'), "the statuses");
  await browser.press("End");
  await browser.press("Enter", "\r");
  await fieldHas("");
}

test("in the browser a new status is created from the options of a channel, and what was written in the input stays", async () => {
  await browser.cdp("Input.insertText", { text: "a draft" });
  await newStatus("terminal");
  await browser.press("Enter", "\r");
  expect(await small()).toBe("");
  await browser.cdp("Input.insertText", { text: "in progress" });
  guri.create("another", "emilia"); // the sidebar has something new, and the field is still there
  await Bun.sleep(200);
  expect(await small()).toBe("in progress");
  await shot("status");
  await browser.press("Enter", "\r");
  await until(() => names().includes("in progress"));
  await until(async () => (await browser.rows("left")).includes("▾ in progress,terminal"), "the channel has it");
  await isClosed();
  expect(await field()).toBe("a draft");

  await newStatus("another");
  await browser.write("in progress");
  await until(async () => (await browser.rows("left")).includes("▾ in progress,another"), "one that was there is only given");
  await isClosed();
  await newStatus("terminal");
  await browser.cdp("Input.insertText", { text: "never" });
  for (const type of ["mousePressed", "mouseReleased"]) await browser.mouse(type, { x: 650, y: 300 });
  await isClosed();
  expect([names().includes("never"), await field()]).toEqual([false, "a draft"]);
  for (const name of ["terminal", "another"]) guri.editChannel(guri.channelId(name), { status: "" });
});

test("in the browser a channel gets its name in its row, also with a key", async () => {
  await browser.value('document.querySelector("#field").value = ""');
  await browser.press("ArrowLeft");
  await until(async () => (await browser.rows("left")).includes(">"), "the sidebar has the keys");
  while (!(await browser.rows("left")).includes(">·trip")) await browser.press("ArrowDown");
  await browser.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "r", code: "KeyR", windowsVirtualKeyCode: 82, modifiers: 2 });
  await fieldHas("trip");
  await shot("rename");
  await browser.write("Long");
  await until(async () => (await said()).includes("a name can only have"), "the error");
  await browser.value("document.activeElement.select()");
  await browser.write("long trip");
  await until(() => guri.exists("terminal/long trip"));
  await until(async () => (await browser.rows("left")).includes(">·long trip"), "its row is still chosen");
  await browser.press("Escape");
});

test("in the terminal the same keys open the same fields, in the row", async () => {
  await terminal.press("#terminal\r", LEFT, "\x13");
  await terminal.sees("new status");
  await terminal.sees("Enter creates it · Escape cancels");
  await terminal.press("\r", "todayX\x7f", `${LEFT.repeat(5)}to do `);
  await until(() => terminal.listed().some((row) => row.startsWith("to do today")), () => terminal.shown());
  await terminal.press("\r");
  await until(() => names().includes("to do today"));
  await terminal.sees("to do today is created");
  await terminal.press("\x13", "gone", ESCAPE);
  await until(() => !terminal.shown().includes("gone"));
  expect(names()).not.toContain("gone");

  await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes("new trip"); });
  await terminal.sees("Ctrl+O options, R rename, S new status");
  await terminal.press("\x12", "\x15", "\x1b[200~old\n trip\x1b[201~");
  await until(() => terminal.listed().includes("old trip"), () => terminal.shown());
  await terminal.press("\r");
  await until(() => guri.exists("terminal/old trip"));
  await terminal.chooses("old trip");
  await terminal.press(ESCAPE);
});

const drawer = () => browser.value('[...document.querySelectorAll(".option")].map((one) => (one.matches(".chosen, [data-highlighted]") ? ">" : "") + one.innerText.trim()).join()');
const lists = (text) => until(async () => await drawer() === text, async () => `${text}, and not ${await drawer()}`);
const erase = () => browser.value('document.activeElement.select()');

test("in the browser a click on the place finds another one, or creates it", async () => {
  await browser.write("#terminal");
  await browser.opens("#terminal");
  await browser.cdp("Input.insertText", { text: "a draft" });
  await shot("label-channel");
  await browser.clickOn("#where .place", "#terminal");
  await fieldHas("#terminal");
  expect((await drawer()).split(",").length).toBeGreaterThan(4);
  expect(await drawer()).toContain(">terminal,");
  await browser.cdp("Input.insertText", { text: "trip" });
  await lists(">terminal/long trip,terminal/old trip,Create #trip");
  await browser.press("ArrowDown");
  await lists("terminal/long trip,>terminal/old trip,Create #trip");
  await shot("place-list");
  await browser.press("Enter", "\r");
  await browser.opens("#terminal/old trip");
  await isClosed();
  expect(await field()).toBe("a draft");

  await browser.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "g", code: "KeyG", windowsVirtualKeyCode: 71, modifiers: 2 });
  await fieldHas("#terminal/old trip");
  await browser.cdp("Input.insertText", { text: "terminal/a new place" });
  await lists(">Create #terminal/a new place");
  await browser.press("Enter", "\r");
  await browser.opens("#terminal/a new place");
  expect([guri.exists("terminal/a new place"), await field()]).toEqual([true, "a draft"]);

  await browser.clickOn("#where .place", "#terminal");
  await fieldHas("#terminal/a new place");
  await browser.write("#terminal/Not this");
  await until(async () => (await said()).includes("can only have"), said);
  expect(await small()).toBe("#terminal/Not this");
  await erase();
  await browser.cdp("Input.insertText", { text: "sales" });
  await until(async () => (await drawer()).startsWith(">sales"), drawer);
  await browser.clickOn(".option", "sales");
  await browser.opens("#sales");
  await browser.clickOn("#where .place", "#sales");
  await fieldHas("#sales");
  for (const type of ["mousePressed", "mouseReleased"]) await browser.mouse(type, { x: 650, y: 200 });
  await isClosed();
  expect([await browser.place(), await field()]).toEqual([expect.stringContaining("#sales"), "a draft"]);
  await browser.value('document.querySelector("#field").value = ""');
});

test("in a narrow page the sidebars open from the header", async () => {
  await browser.cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: false });
  await until(() => browser.value("innerWidth === 390 && !document.querySelector('#left').offsetWidth && document.querySelector('#header [aria-label=\"Show the direct messages\"]').offsetWidth > 0"), "it is narrow");
  await shot("narrow");
  for (const [side, x] of [["left", 0], ["right", 1]]) {
    const isSeen = () => browser.value(`((box) => box.width > 0 && box.right > 0 && box.left < innerWidth)(document.querySelector("#${side}").getBoundingClientRect())`);
    expect(await isSeen()).toBe(false);
    await browser.clickOn(`#header [aria-label='${x ? "Show the direct messages" : "Show the channels"}']`, "");
    await until(isSeen, `the ${side} one`);
    if (!x) await shot("narrow-left");
    await browser.press("Escape");
    await until(async () => !await isSeen(), `the ${side} one is away`);
  }
  await browser.clickOn("#where .place", "#sales");
  await fieldHas("#sales");
  await shot("narrow-field");
  expect(await browser.value("document.documentElement.scrollWidth")).toBe(390);
  await browser.press("Escape");
  await browser.cdp("Emulation.clearDeviceMetricsOverride");
});

test("in the terminal a key opens the same field", async () => {
  await terminal.press("a draft", "\x07");
  await terminal.sees("Enter goes · ↑ ↓ choose · Escape cancels");
  await terminal.press("trip");
  await terminal.sees("Create #trip");
  await terminal.press(DOWN, "\r");
  await until(() => /#terminal\/old trip.*a draft/.test(terminal.shown().split("\n").at(-1)), () => terminal.shown());
  await terminal.press("\x07", "terminal/one more", "\r");
  await until(() => guri.exists("terminal/one more"));
  await until(() => /#terminal\/one more.*a draft/.test(terminal.shown().split("\n").at(-1)), () => terminal.shown());
  await terminal.press("\x07", "\t", "\x12", ESCAPE); // keys that write nothing leave the name
  await terminal.press("\x07", "\t");
  expect(terminal.shown().split("\n").at(-1)).toContain("#terminal/one more");
  await terminal.press(ESCAPE, "\x05", ...Array(16).fill("\x1b[200~line\n\x1b[201~"), "\x07", "#sal");
  await terminal.sees("#sal ");
  await terminal.sees("Create #sal");
  await terminal.press(ESCAPE, "\x15");
  await until(() => !terminal.shown().includes("Create #sal"));
  while (/line/.test(terminal.shown())) await terminal.press("\x7f\x7f\x7f\x7f\x7f");
  await terminal.press("a draft", "\x07", "#sal", ESCAPE);
  await until(() => /#terminal\/one more.*a draft/.test(terminal.shown().split("\n").at(-1)), () => terminal.shown());
  await terminal.press("\x05\x15");
});

test("the list of the commands has only the few that there are, in the two screens", async () => {
  const names = "/help,/link,/clear,/compact,/model,/quit";
  await browser.press("/", "/");
  await until(() => browser.value('Boolean(document.querySelector("#words .option"))'), "the list");
  expect((await browser.value('[...document.querySelectorAll("#words .option span")].map((one) => one.textContent.split(" ")[0]).join()'))).toBe(names);
  await browser.value('document.querySelector("#field").value = ""');
  await terminal.press("/");
  await terminal.sees("/compact");
  expect([...terminal.shown().matchAll(/│ {1,2}(\/\w+)/g)].map(([, name]) => name).join()).toBe(names);
  await terminal.press("\x15");
});

test("a click on a subchannel opens it", async () => {
  await browser.write("#terminal");
  await browser.opens("#terminal");
  await browser.clickOn(".card", "one more");
  await browser.opens("#terminal/one more");
});

test("what a channel has is seen while it is chosen, with the key of its options", async () => {
  guri.editChannel(guri.channelId("sales"), { goal: "sell ten boats" });
  await terminal.press("#'my sales'\r", LEFT);
  await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes("#sales"); });
  await terminal.sees("sell ten boats");
  await terminal.sees("· Ctrl+O options");
  await terminal.press(ESCAPE);
});

test("the options of a row are the same in the two screens", async () => {
  guri.editStatus("doing", { key: "d" });
  await browser.write("#sales");
  await browser.opens("#sales");
  await browser.press("ArrowLeft");
  await until(async () => (await browser.rows("left")).includes(">"), "the sidebar has the keys");
  while (!(await browser.rows("left")).includes(">terminal")) await browser.press("ArrowDown");
  await browser.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "o", code: "KeyO", windowsVirtualKeyCode: 79, modifiers: 2 });
  const titles = () => browser.value('[...document.querySelectorAll(".menu .item")].filter((one) => one.checkVisibility()).map((one) => one.querySelector("span").textContent).join()');
  await until(titles, "the menu");
  await shot("options");
  const inBrowser = await titles();
  await browser.press("Escape");

  await terminal.press("#sales\r", LEFT);
  await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes("#terminal"); });
  await terminal.press("\x0f");
  await terminal.sees("Enter chooses · ↑ ↓ move · Escape goes back");
  const inTerminal = terminal.shown().split("\n").flatMap((row) => row.match(/│ {1,2}([A-Z][^│]*?)( ›)? *│/)?.[1].trim() ?? []);
  expect(inTerminal.join()).toBe("Open,See what is inside,Status,New channel inside…,Rename…");
  expect(inBrowser).toBe("Open,Status,New channel inside…,Rename…"); // it is already seen there
});

test("in the terminal each option does what it says", async () => {
  const status = () => guri.statuses().find(({ name }) => name === "doing");
  await terminal.press(DOWN, DOWN, "\r");
  await terminal.sees("✓ No status");
  await terminal.press(ESCAPE);
  await terminal.sees("New channel inside…");
  await terminal.press("\r");
  await until(async () => { await terminal.press(DOWN); return /(^|,)doing\b/.test(terminal.chosen()); }, terminal.shown);
  await terminal.press("\r");
  await until(() => terminal.listed().some((row) => row.includes("▾ doing")), () => terminal.shown());
  expect(terminal.chosen()).toContain("#terminal");

  await terminal.press("\x0f", DOWN, DOWN, DOWN, "\r");
  await terminal.sees("Enter goes · ↑ ↓ choose · Escape cancels");
  await terminal.press("made here", "\r");
  await until(() => guri.exists("terminal/made here"));

  await terminal.press("#sales\r", LEFT);
  await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes("▾ doing"); });
  await terminal.press("\x0f", DOWN, "\r");
  await until(() => status().pinned);
  await terminal.press("\x0f");
  await terminal.sees("✓ Keep it above the others");
  await terminal.press(DOWN, DOWN, DOWN, "\r", "z");
  await until(() => status().key === "z");
  await terminal.press("\x0f", "\r");
  await until(() => terminal.listed().some((row) => row.includes("▸ doing")), () => terminal.shown());
  await terminal.press("\x0f", "\r", ESCAPE);
});
