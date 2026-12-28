/** A message of anybody is changed in the browser, and what it had before is there. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, open, opens, press, value, write } = createBrowser(guri);
const type = (text) => cdp("Input.insertText", { text });
const change = (id, text, from) => guri.call("PATCH /messages/:id", { id, text, from }, { person: "ana" });
let id;
const control = async (key, code) => { for (const type of ["rawKeyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: code, modifiers: 2 }); };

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
  await has(".change .rubric-removed", "the plan is ready");
  await has(".change .rubric-added", "the plan");
  await click(".change .open", "emilia changed the text");
  await gone(".change .rubric-removed");
  await click(".of-log .button", "Back");
  await has(".message .text", "the plan is ready and long");
  await change(id, "the plan is short", 2);
  await has(".message .changed", "edited by ana");
});

test("the changes of a channel are in its options, only when there is one", async () => {
  await click("#header [aria-label='What to do with it']");
  await has(".menu .item", "Notify me of");
  await Bun.sleep(200);
  await gone(".menu .item", "Changes");
  await press("Escape");
  await gone(".menu");
  await guri.call("PATCH /channels/:channel", { channel: guri.channelId("sales"), goal: "ten new clients" }, { person: "ana" });
  await control("o", 79);
  await click(".menu .item", "Changes");
  await has("#header h1", "Changes of #sales");
  await has(".change", "ana set the goal");
  await press("ArrowDown");
  await press("Enter", "\r");
  await has(".change .version", "It had nothing");
  await press("Escape");
  await gone(".change");
});

test("the keys choose a message, change it and show its changes", async () => {
  await control("x", 88);
  await has(".message.chosen", "the plan is short");
  await has("#where .ways", "Enter changes it");
  await press("h", "h");
  await has(".change", "ana changed the text");
  await press("Escape");
  await gone(".change");
  await control("x", 88);
  await press("Enter", "\r");
  await has(".message textarea");
  await press("Escape");
  await gone(".message textarea");
  expect(await value("document.activeElement.id")).toBe("field");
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

test("an edit that starts again is the one that is half written", async () => {
  await click(".message .text", "my plan");
  await click(".message:hover .edit");
  await type(" and more");
  await click("#field");
  await control("x", 88);
  await has(".message.chosen", "my plan");
  await press("e", "e");
  await until(() => value('document.activeElement.value === "my plan and more"'));
  expect(await value('document.querySelectorAll(".message textarea").length')).toBe(1);
  await press("Escape");
  await gone(".message textarea");
});

test("what is half written is there after another channel, and Escape forgets it", async () => {
  const edit = async () => {
    await click(".message .text", "my plan");
    await click(".message:hover .edit");
    await has(".message textarea");
    return value("document.activeElement.value");
  };
  await edit();
  await type(" of wood");
  await click("#left .channel", "terminal");
  await opens("#terminal");
  await click("#left .channel", "sales");
  await opens("#sales");
  await value("window.old = true, location.reload()");
  await until(() => value('!window.old && document.readyState === "complete" && !document.querySelector("#door")'), "the page again");
  await opens("#sales");
  expect(await edit()).toBe("my plan of wood");
  await press("Escape");
  await gone(".message textarea");
  expect(await edit()).toBe("my plan");
  await press("Escape");
});

test("a change that is not saved after going to another channel says so, and waits there", async () => {
  await click(".message .text", "my plan");
  await click(".message:hover .edit");
  await type(" of iron");
  await value('{ const real = fetch; window.fetch = async (...given) => { if (given[1]?.method !== "PATCH") return real(...given); window.fetch = real; await new Promise((done) => { window.fails = done; }); throw new Error("no network"); }; }');
  await click(".message button", "Save");
  await until(() => value("Boolean(window.fails)"));
  await click("#left .channel", "terminal");
  await opens("#terminal");
  await value("window.fails()");
  await has(".toast", "What you changed in #sales was not saved, and it is there when you change that message again");
  await click("#left .channel", "sales");
  await opens("#sales");
  await click(".message .text", "my plan");
  await click(".message:hover .edit");
  await until(() => value('document.activeElement.value === "my plan of iron"'));
  await press("Escape");
});

test("a command and what guri says cannot be changed", async () => {
  await write("@guri /help");
  await write("/help");
  await has(".message.system");
  expect(await value('[...document.querySelectorAll(".message.system .edit")].every((one) => one.hidden)')).toBe(true);
});
