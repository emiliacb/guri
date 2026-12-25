/** A message of anybody is changed in the browser, and what it had before is there. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, open, opens, press, value, write } = createBrowser(guri);
const type = (text) => cdp("Input.insertText", { text });
const change = (id, text, from) => guri.call("PATCH /messages/:id", { id, text, from }, { person: "ana" });
let id;

beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.join("sales", "ana");
  id = guri.send("the plan is ready", { channel: guri.channelId("sales"), author: "ana" }).id;
  await open();
  await login();
  await write("#sales");
  await opens("#sales");
}, 30_000);
afterAll(close);

test("what somebody else wrote is changed in its place, and says who did it", async () => {
  await click(".message .text", "the plan is ready");
  await click(".message:hover .edit");
  await has(".message textarea");
  await press("Escape");
  await gone(".message textarea");
  expect(await value("document.activeElement.id")).toBe("field");
  await click(".message .text", "the plan is ready");
  await click(".message:hover .edit");
  await click(".message textarea");
  await press("End");
  await type(" and long");
  await click(".message button", "Save");
  await has(".message .text", "the plan is ready and long");
  await has(".message .changed", "edited by emilia");
  expect(await value('document.querySelectorAll(".message").length')).toBe(1);
});

test("its changes are one line for each, with what it said in the ones that are opened", async () => {
  await click(".changed", "edited by emilia");
  await has("#header h1", "Changes of what ana wrote");
  await click(".change .open", "emilia changed the text");
  await has(".change .version", "the plan is ready");
  await click(".change .open", "emilia changed the text");
  await gone(".change .version");
  await click(".of-log .button", "Back");
  await has(".message .text", "the plan is ready and long");
  await change(id, "the plan is short", 2);
  await has(".message .changed", "edited by ana");
});

test("who writes over a change of somebody else keeps their text, and knows what the other one says", async () => {
  await click(".message .text", "the plan is short");
  await click(".message:hover .edit");
  await value('document.querySelector(".message textarea").select()');
  await type("my plan");
  await change(id, "the plan of ana", 3);
  await click(".message button", "Save");
  await has(".message .problem", "ana changed it while you were writing, and now it says: “the plan of ana”");
  expect(await value('document.querySelector(".message textarea").value')).toBe("my plan");
  await click(".message button", "Save");
  await has(".message .text", "my plan");
  expect(errors).toEqual([]);
});

test("a command and what guri says cannot be changed", async () => {
  await write("@guri /help");
  await write("/help");
  await has(".message.system");
  expect(await value('[...document.querySelectorAll(".message.system .edit")].every((one) => one.hidden)')).toBe(true);
});
