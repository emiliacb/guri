/** The field of the messages, which shows its Markdown as it is written, in the page and in the window. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { findProgram } from "../../plugins/desktop/window.js";
import { MAIN, createBrowser } from "../browser.js";
import { createDesktop, hasEditor } from "../desktop.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, close, errors, login, open, opens, press, settled, value, write } = createBrowser(guri);

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  await open();
  await login();
  await write("#sales");
  await opens("#sales");
  await isRubric();
}, 30_000);
afterAll(close);

const isRubric = () => until(() => value('document.querySelector("#field")?.isContentEditable'), "the field is of Rubric");
const type = (text) => cdp("Input.insertText", { text });
const draft = () => value('document.querySelector("#field").value');
const put = (text) => value(`document.querySelector("#field").value = ${JSON.stringify(text)}`);
const compose = (text) => cdp("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
/** Enter with Shift, or with the number of another key. */
const enter = (more) => cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...more });
const sent = (text) => until(() => guri.find("m.content ->> '$.text' = ?", text).length, `${text} is sent`);
const isSent = (text) => guri.find("m.content ->> '$.text' = ?", text).length > 0;

test("it shows the format, and what is sent is its Markdown", async () => {
  await type("**two** pots");
  expect(await value('getComputedStyle([...document.querySelectorAll("#field span")].find((one) => one.textContent === "two")).fontWeight')).toBe("650");
  await enter({ modifiers: 8 });
  await type("- one");
  await enter({ modifiers: 8 });
  await type("two");
  expect(await draft()).toBe("**two** pots\n- one\n- two");
  await press("Enter", "\r");
  await sent("**two** pots\n- one\n- two");
  expect(await draft()).toBe("");
});

test("Enter is of what is being composed, and what is composed is sent whole", async () => {
  await compose("に");
  await enter({ windowsVirtualKeyCode: 229 });
  await settled();
  expect(isSent("に")).toBe(false);
  await type("日本");
  expect(await draft()).toBe("日本");
  await compose("語");
  expect(await draft()).toBe("日本語");
  await value('document.querySelector(".send").click()');
  await sent("日本語");
  expect(await draft()).toBe("");
});

test("a name is completed in the middle of a text, and that can be undone", async () => {
  await type("tell @gur of it");
  await value('document.querySelector("#field").setSelectionRange(9, 9)');
  await press("ArrowRight");
  await press("ArrowLeft");
  await type("i");
  await press("Tab");
  expect(await draft()).toStartWith("tell @Guri ");
  expect(await draft()).toEndWith(" of it");
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: MAIN });
  expect(await draft()).toBe("tell @guri of it");
  await put("");
});

test("a link to a page is completed, with its headings and the text that is shown, and Enter does not send it", async () => {
  const { join } = await guri.call("POST /wiki/pages", { name: "Kitchen" }, { person: "emilia" });
  await guri.call("PATCH /wiki/pages", { channel: join, text: "# Pots\n\n# Knives" }, { person: "emilia" });
  const listed = (text) => until(async () => (await value('document.querySelector(".rubric-options:popover-open")?.innerText'))?.includes(text), `${text} is offered`);
  await type("see ");
  for (const letter of "[[kit") await type(letter);
  expect(await draft()).toBe("see [[kit]]");
  await listed("Kitchen");
  await press("Enter", "\r");
  expect(await draft()).toBe("see [[Kitchen]]");
  await press("ArrowLeft");
  await press("ArrowLeft");
  for (const letter of "#kn") await type(letter);
  await listed("Knives");
  await press("Enter", "\r");
  await press("ArrowLeft");
  await press("ArrowLeft");
  await type("|");
  await listed("Text shown");
  await type("the sharp ones");
  await press("Enter", "\r");
  await type(".");
  await press("Enter", "\r");
  await sent("see [[Kitchen#Knives|the sharp ones]].");
  await until(() => value('[...document.querySelectorAll("#thread .page-link")].some((one) => one.textContent === "the sharp ones")'), "only the words");
});

test("where nothing can be written, no key changes the draft", async () => {
  await type("one");
  await type(" two");
  await value('document.querySelector("#field").readOnly = true');
  await value('document.querySelector("#field").setSelectionRange(0, 3)');
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: MAIN });
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "x", code: "KeyX", windowsVirtualKeyCode: 88, modifiers: MAIN, commands: ["cut"] });
  await enter({ modifiers: 8 });
  await value('document.querySelector("#field").dispatchEvent(new ClipboardEvent("cut", { clipboardData: new DataTransfer(), cancelable: true, bubbles: true }))');
  expect(await draft()).toBe("one two");
  await value('document.querySelector("#field").readOnly = false');
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: MAIN });
  expect(await draft()).not.toBe("one two");
  await put("");
});

test("what is written goes on when the page is loaded again, and in the field of before if there is no editor", async () => {
  await type("a **draft**");
  await value("globalThis.isBefore = true; location.reload()");
  await until(() => value("!globalThis.isBefore && Boolean(globalThis.settled)"), "it is loaded");
  await isRubric();
  await until(async () => await draft() === "a **draft**");
  await cdp("Network.enable");
  await cdp("Network.setBlockedURLs", { urls: ["*/rubric.js*"] });
  await value("globalThis.isBefore = true; location.reload()");
  await until(() => value("!globalThis.isBefore && Boolean(globalThis.settled) && document.activeElement?.id === 'field'"), "it is loaded without the editor");
  await Bun.sleep(300);
  expect(await value('document.querySelector("#field").matches("textarea")')).toBe(true);
  expect(await draft()).toBe("a **draft**");
  await type(" more");
  await press("Enter", "\r");
  await sent("a **draft** more");
  await cdp("Network.setBlockedURLs", { urls: [] });
});

test("nothing failed in the page", () => expect(errors).toEqual([]));

test.skipIf(!findProgram())("in the window", async () => {
  const desktop = createDesktop(guri, undefined, ["1000", "700"]);
  await desktop.open();
  await desktop.login();
  await desktop.sees("sales");
  await desktop.write("#sales");
  await desktop.key("enter");
  await desktop.ask({ do: "write", text: "**three**" });
  await desktop.ask({ do: "key", key: "shift+enter" });
  await desktop.ask({ do: "write", text: "- one" });
  await desktop.ask({ do: "key", key: "shift+enter" });
  await desktop.ask({ do: "write", text: hasEditor ? "two" : "- two" }); // Rubric goes on with the list
  await desktop.ask({ do: "key", key: "enter" });
  await sent("**three**\n- one\n- two");
  await desktop.ask({ do: "write", text: "@gur" });
  await desktop.ask({ do: "key", key: "enter" });
  await desktop.ask({ do: "write", text: "hi" });
  await desktop.ask({ do: "key", key: "backspace" });
  await desktop.ask({ do: "key", key: "enter" });
  await sent("@Guri h");
  if (!hasEditor) return desktop.close(); // what is next is of Rubric
  const letters = async (text) => { for (const letter of text) await desktop.ask({ do: "write", text: letter }); };
  await letters("[[kit");
  await until(() => desktop.said("answer")?.card?.options?.[0]?.title === "Kitchen", () => `the page is offered: ${JSON.stringify(desktop.sent.filter(({ answer, plugin }) => answer || plugin))} ${desktop.text("draft")}`);
  await desktop.ask({ do: "key", key: "enter" });
  await desktop.ask({ do: "key", key: "left" });
  await desktop.ask({ do: "key", key: "left" });
  await letters("#po");
  await until(() => desktop.said("answer").card.options?.[0]?.title === "Pots", "the heading is offered");
  await desktop.ask({ do: "key", key: "enter" });
  await desktop.ask({ do: "key", key: "enter" });
  await sent("[[Kitchen#Pots]]");
  desktop.close();
}, 120_000); // a window without a graphics card is slow
