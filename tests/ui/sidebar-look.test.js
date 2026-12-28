/** How the sidebars of the page look after they are used for a while: what is in one line, and what is cut. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway } from "../setup.js";

const guri = createGateway();
const { close, errors, has, login, open, unfold, value } = createBrowser(guri);

/** How far from the left the first thing that a node shows is. */
const startOf = (selector) => value(`(() => { const node = document.querySelector('${selector}'); return Math.round(node.getBoundingClientRect().x + parseFloat(getComputedStyle(node).paddingLeft)); })()`);

setDefaultTimeout(20_000);
beforeAll(async () => {
  await open();
  await login();
}, 30_000);
afterAll(close);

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
