/** What another person saves, what is not saved after a reload, names that are taken and a narrow window. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, has, login, open, opens, still, value, write } = createBrowser(guri);
const person = { person: "emilia" };
const LONG = Array.from({ length: 60 }, (_, i) => `line ${i}`).join("\n\n");

beforeAll(async () => {
  await guri.call("POST /wiki/pages", { name: "beta", text: "x" }, person);
  await guri.call("POST /wiki/pages", { name: "long", text: LONG }, person);
  await guri.call("POST /wiki/pages", { name: "shared", text: "mine" }, person);
  await open();
  await login();
  await write("#wiki/long");
  await opens("Long");
}, 60_000);
afterAll(close);

test("Edit puts the cursor where one was reading", async () => {
  await value('document.querySelector(".of-pages").scrollTop = 900');
  await click(".turns .mode");
  await until(() => value('Boolean(getSelection().anchorNode?.parentElement.closest(".writer > .rubric"))'), "the field has the cursor");
  await cdp("Input.insertText", { text: " HERE" });
  const line = await value('document.querySelector(".writer > .rubric").textContent.match(/line (\\d+) HERE/)?.[1]');
  expect(Number(line)).toBeGreaterThan(5);
});

test("after a reload what is not saved is said to be so", async () => {
  await cdp("Page.reload");
  await has(".turns .unsaved", "Not saved");
  expect(await value('document.querySelector(".turns .unsaved").checkVisibility()')).toBe(true);
  expect(await value('document.querySelector(".verify").checkVisibility()')).toBe(false);
  await click(".turns button", "Cancel");
});

test("what somebody else saves leaves a letter that is half written, and then it is not saved over theirs", async () => {
  await value('location.hash = "#/channels/wiki/shared"');
  await has(".wiki h1", "Shared");
  await click(".turns .mode");
  await has(".part.writable .rubric");
  await value('document.querySelector(".writer > .rubric").focus()');
  const theirs = async (text) => {
    const { page } = await guri.call("GET /wiki", { channel: guri.channelId("wiki/shared") }, person);
    await guri.call("PATCH /wiki/pages", { channel: page.channel, text, from: page.body.from }, person);
  };
  const written = () => value('document.querySelector(".writer > .rubric").innerText');
  await cdp("Input.imeSetComposition", { text: "´", selectionStart: 1, selectionEnd: 1 });
  await theirs("theirs, while composing");
  await Bun.sleep(300);
  expect(await written()).not.toContain("theirs");
  await cdp("Input.insertText", { text: "á" });
  await click(".turns .mode");
  await has(".wiki", "changed it while you were writing");
  expect(errors).toEqual([]);
});

test("a page that is emptied is saved, and says that there is nothing", async () => {
  await click(".turns button", "Cancel");
  await value('location.hash = "#/channels/wiki/beta"');
  await has(".wiki h1", "Beta");
  await click(".turns .mode");
  await has(".part.writable .rubric");
  await click(".writer > .rubric > div > div");
  for (const command of ["moveToEndOfDocument", "deleteBackward"]) await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Unidentified", commands: [command] });
  await click(".turns .mode");
  await has(".wiki", "Nothing here yet");
  const { page } = await guri.call("GET /wiki", { channel: guri.channelId("wiki/beta") }, person);
  expect([page.body.text, errors]).toEqual(["", []]);
});

test("at every width the title, the words of the bar and the text start in one column, and the formats are in one line", async () => {
  await value('location.hash = "#/channels/wiki/long"');
  await has(".wiki h1", "Long");
  await click(".turns .mode");
  await has(".part.writable .rubric");
  for (const [width, height, mobile] of [[1440, 900], [1024, 700], [700, 700], [390, 760, true]]) {
    await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: Boolean(mobile) });
    await until(() => value(`innerWidth === ${width}`), "the page has that width");
    await still();
    const measure = () => value('(() => { const x = (s) => Math.round(document.querySelector(s).getBoundingClientRect().x); const row = document.querySelector(".page-bar .formats"); const seen = [...row.querySelectorAll("button")].filter((one) => one.checkVisibility()); return [x(".wiki h1"), x(".writer > .rubric > div > div"), document.querySelector(".page-bar").checkVisibility() && x(".page-bar .kind > span"), new Set(seen.map((one) => Math.round(one.getBoundingClientRect().y))).size, row.scrollWidth - row.clientWidth]; })()');
    const [title, text, kind, lines, over] = await measure();
    expect([width, title - text]).toEqual([width, 0]);
    if (mobile) continue; // its formats are in a line that is scrolled
    expect([width, kind - text, lines, over]).toEqual([width, 0, 1, 0]);
  }
  await cdp("Emulation.setDeviceMetricsOverride", { width: 700, height: 700, deviceScaleFactor: 1, mobile: false });
  await value('document.querySelector(".page-bar .kind").focus()');
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "End", code: "End" });
  expect(await value('document.activeElement.ariaLabel')).toBe("All the formats");
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
  await has(".menu .item");
  expect(errors).toEqual([]);
});

test("a name that is taken or not valid is said of a page", () => {
  expect(() => guri.create("wiki/beta", "emilia")).toThrow("there is already a page called beta");
  expect(() => guri.rename(guri.channelId("wiki/long"), "beta")).toThrow("there is already a page called beta");
});
