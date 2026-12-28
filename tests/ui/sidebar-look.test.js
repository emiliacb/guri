/** The sidebars of the page after they are used for a while: what is in one line, what is cut, and what the keys do on each row. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addChats, createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, has, login, open, press, settled, unfold, value, write } = createBrowser(guri);

/** How far from the left the first thing that a node shows is. */
const startOf = (selector) => value(`(() => { const node = document.querySelector('${selector}'); return Math.round(node.getBoundingClientRect().x + parseFloat(getComputedStyle(node).paddingLeft)); })()`);

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.editChannel(guri.create("sales", "emilia"), { favorite: true }, "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  addChats(guri, { "helper/emilia/report": { state: "working", agent: "helper", by: "emilia", on: null, since: Date.now() } });
  guri.channelId("helper/emilia/report");
  guri.join("helper/emilia/report", "emilia");
  await open();
  await login();
}, 30_000);
afterAll(close);

test("Ctrl+R on a favorite renames its channel", async () => {
  const id = guri.channelId("sales");
  await click("#left .row", "sales"); // the favorite is the first one
  await press("Escape");
  await press("ArrowLeft");
  for (const type of ["rawKeyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key: "r", code: "KeyR", windowsVirtualKeyCode: 82, modifiers: 2 });
  await settled();
  await until(() => value('document.activeElement.value === "sales"'), "the field has its name");
  await value("document.activeElement.select()");
  await write("orders");
  await until(() => guri.channelPath(id) === "orders", () => guri.channelPath(id));
});

test("the note and the header of a group of a part without a title are in line with its rows", async () => {
  await unfold("Routines");
  await unfold("Files");
  await has("#left .status", "Only you can open it");
  await has("#left .note", "Nothing here yet");
  const row = await startOf("#left .status ~ .nested .name");
  expect(await startOf("#left .status .icon")).toBe(row);
  expect(await startOf("#left .note:not([hidden])")).toBe(row);
  expect(errors).toEqual([]);
});

test("the clock of a chat that says nothing is in line with its name", async () => {
  await has("#right .job .since");
  const middle = (selector) => value(`(({ y, height }) => Math.round(y + height / 2))(document.querySelector("#right .job ${selector}").getBoundingClientRect())`);
  expect(Math.abs(await middle(".since") - await middle("b"))).toBeLessThanOrEqual(1);
});
