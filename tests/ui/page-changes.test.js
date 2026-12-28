/** What changed in a page, line by line in the browser: how it is seen, where the keys go, and that nothing of it is run. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, open, opens, press, value, write } = createBrowser(guri);
const same = Array.from({ length: 12 }, (_, i) => `Line ${i} says the same.`).join("\n");
const page = (boats, owner, end) => `# The boats\n\nWe have ${boats} boats in the port.\n\n${same}\n\n| Boat | Owner |\n| --- | --- |\n| Ana | ${owner} |\n| Rio | Lucy |\n\n${end}`;
const before = page("ten big", "Tom", "This goes away.");
const after = page("twelve small", "Tomas", '<img src=x onerror="window.ran = 1">');

beforeAll(async () => {
  guri.create("sales", "emilia");
  const { id } = guri.dispatch({ channel: guri.channelId("sales"), author: "emilia", content: { text: before } });
  await guri.call("PATCH /messages/:id", { id, text: after, from: 1 }, { person: "emilia" });
  await open();
  await login();
  await write("#sales");
  await opens("#sales");
  await click(".changed");
  await has(".change", "emilia changed the text");
}, 30_000);
afterAll(close);

const chosen = () => value('[...document.querySelectorAll(".rubric-chosen")].map((one) => one.textContent).join()');

test("each line that changed has its color, and nothing of the text is run", async () => {
  await press("ArrowDown");
  await press("Enter", "\r");
  await has(".rubric-removed", "ten big");
  await has(".rubric-added", "twelve small");
  await has(".rubric-changed", "Tomas");
  await has(".rubric-folded", "lines with no changes");
  await has(".rubric-added", "<img src=x onerror");
  expect(await value("[typeof ran, document.querySelectorAll('.compared img').length]")).toEqual(["undefined", 0]);
});

test("the keys go to each change, and open what is folded", async () => {
  await press("ArrowDown");
  await until(async () => (await chosen()).includes("ten big"), "the first change");
  await press("Enter", "\r");
  await until(async () => (await chosen()).includes("lines with no changes"), "what is folded");
  await press("Enter", "\r");
  await gone(".rubric-folded");
  await has(".compared", "Line 5 says the same.");
  await until(async () => (await chosen()).includes("Tom"), "the change of the table");
  await press("Escape");
  await gone(".change");
});

test("the mouse opens what is folded, also in a phone", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 780, deviceScaleFactor: 2, mobile: true });
  await click(".changed");
  await click(".change .open", "emilia changed the text");
  await click(".rubric-folded", "lines with no changes");
  await gone(".rubric-folded");
  await has(".compared", "Line 5 says the same.");
  expect(await chosen()).toBe("");
  expect(await value("document.documentElement.scrollWidth <= innerWidth")).toBe(true);
  expect(errors).toEqual([]);
});
