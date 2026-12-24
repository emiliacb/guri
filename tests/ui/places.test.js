/** Where to go and what to do with a row, in the two screens. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";
import { DOWN, ESCAPE, LEFT, createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const terminal = createTerminal(guri);
const field = () => browser.value('document.querySelector("#field").value');
const said = () => browser.value('document.querySelector("#status").innerText');

beforeAll(async () => {
  for (const path of ["sales", "terminal/trip"]) guri.create(path, "emilia");
  await Promise.all([terminal.open(), browser.open().then(browser.login)]);
}, 30_000);
afterAll(async () => {
  terminal.screen.kill();
  await browser.close();
});

test("while there is no channel, its place in the prompt is gray", async () => {
  const colors = () => browser.value('(({ color, backgroundColor }) => [color, backgroundColor, getComputedStyle(document.querySelector("#status")).color].join("|"))(getComputedStyle(document.querySelector("#prompt .place")))');
  const [text, back, quiet] = (await colors()).split("|");
  expect(text).toBe(quiet);
  expect(terminal.shown().split("\n").at(-1)).toContain("no channel");
  expect([...terminal.rows].sort(([a], [b]) => a - b).at(-1)[1]).toMatch(/\x1b\[(38;5;244|90)m ?no channel/);
  await browser.write("#terminal");
  await browser.opens("#terminal");
  const [open, accent] = (await colors()).split("|");
  expect([open === text, accent === back]).toEqual([false, false]);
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
const isClosed = () => until(() => browser.value('!document.querySelector(".small") && document.activeElement.id === "field"'), "the small field is closed, and the input has the keys");
const names = () => guri.statuses().map(({ name }) => name);

test("in the browser + status turns into a field, and what was written in the input stays", async () => {
  await browser.cdp("Input.insertText", { text: "a draft" });
  await browser.clickOn("#left .act", "status");
  await fieldHas("");
  expect(await browser.value('[...document.querySelectorAll("#left .act")].some((one) => one.textContent === "status")')).toBe(false);
  await browser.press("Enter", "\r");
  expect(await small()).toBe("");
  await browser.cdp("Input.insertText", { text: "in progress" });
  guri.create("another", "emilia"); // the sidebar has something new, and the field is still there
  await Bun.sleep(200);
  expect(await small()).toBe("in progress");
  await shot("status");
  await browser.press("Enter", "\r");
  await until(() => names().includes("in progress"));
  await isClosed();
  expect(await said()).toContain("in progress is created");
  expect(await field()).toBe("a draft");

  await browser.clickOn("#left .act", "status");
  await fieldHas("");
  await browser.write("in progress");
  await until(async () => (await said()).includes("there is already a status"), "the error");
  expect(await small()).toBe("in progress");
  await browser.press("Escape");
  await isClosed();
  await browser.clickOn("#left .act", "status");
  await fieldHas("");
  await browser.cdp("Input.insertText", { text: "never" });
  for (const type of ["mousePressed", "mouseReleased"]) await browser.mouse(type, { x: 650, y: 300 });
  await isClosed();
  expect([names().includes("never"), await field()]).toEqual([false, "a draft"]);
});

test("in the browser a channel gets its name in its row, also with a key", async () => {
  await browser.value('document.querySelector("#field").value = ""');
  await browser.press("ArrowLeft");
  await until(async () => (await browser.rows("left")).includes(">"), "the sidebar has the keys");
  while (!(await browser.rows("left")).includes(">trip")) await browser.press("ArrowDown");
  await browser.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "r", code: "KeyR", windowsVirtualKeyCode: 82, modifiers: 2 });
  await fieldHas("trip");
  await shot("rename");
  await browser.write("Long");
  await until(async () => (await said()).includes("a name can only have"), "the error");
  await browser.value("document.activeElement.select()");
  await browser.write("long trip");
  await until(() => guri.exists("terminal/long trip"));
  await until(async () => (await browser.rows("left")).includes(">long trip"), "its row is still chosen");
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
  await terminal.sees("Ctrl+R rename · Ctrl+S new status");
  await terminal.press("\x12", "\x15", "\x1b[200~old\n trip\x1b[201~");
  await until(() => terminal.listed().includes("old trip"), () => terminal.shown());
  await terminal.press("\r");
  await until(() => guri.exists("terminal/old trip"));
  await terminal.chooses("old trip");
  await terminal.press(ESCAPE);
});
