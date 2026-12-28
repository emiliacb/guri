/** Each code of a message or a page has a button that copies it, as it is written. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const TEXT = ["here is how", "```sh", "echo one", "```", "and a long one", "```js", `const long = "${"x".repeat(300)}";`, "  indented();", "", "```", "- in a list", "  ```", "  listed", "  ```"].join("\n");
const CODES = ["echo one", `const long = "${"x".repeat(300)}";\n  indented();`, "listed"];

const guri = createGateway();
const { cdp, click, close, errors, has, login, open, opens, value, write } = createBrowser(guri);

beforeAll(async () => {
  guri.create("code", "emilia");
  guri.dispatch({ channel: guri.channelId("code"), author: "ana", content: { text: TEXT } });
  await open();
  await login();
  await write("#code");
  await opens("#code");
  // the clipboard of who runs this stays as it was
  await value(`window.copied = []; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => { copied.push(text); } } })`);
}, 30_000);

afterAll(close);

const last = () => value("copied.at(-1)");
const button = (i) => `document.querySelectorAll("#thread .copy-code")[${i}]`;

test("the button of each code copies its text, and says that it did", async () => {
  await until(() => value(`document.querySelectorAll("#thread .copy-code").length === 3`), "three buttons");
  for (const [i, code] of CODES.entries()) {
    await value(`${button(i)}.click()`);
    await until(async () => await last() === code, async () => `${code}, and not ${await last()}`);
  }
  await until(() => value(`document.querySelector("body > [role=status]").textContent === "Copied"`), "it is said");
  await until(() => value(`${button(2)}.querySelector(".icon").style.getPropertyValue("--icon").includes("copy")`), "the icon comes back");
});

test("the button covers no text, also of one line or in one that scrolls", async () => {
  expect(await value(`[...document.querySelectorAll("#thread .code")].map((code) => {
    const pre = code.querySelector("pre").getBoundingClientRect();
    const button = code.querySelector(".copy-code").getBoundingClientRect();
    const box = code.getBoundingClientRect();
    return pre.right <= button.left && button.right <= box.right && button.bottom <= box.bottom && button.top >= box.top;
  })`)).toEqual([true, true, true]);
});

test("it is seen with the pointer or the keys in its code", async () => {
  const opacity = () => value(`getComputedStyle(${button(0)}).opacity`);
  await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
  await value("document.activeElement.blur()");
  await until(async () => await opacity() === "0", "hidden");
  await value(`${button(0)}.focus()`);
  expect(await opacity()).toBe("1");
});

test("over http from another computer it copies without a clipboard", async () => {
  await value(`Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    addEventListener("copy", (event) => { const { value, selectionStart, selectionEnd } = document.activeElement; copied.push(value.slice(selectionStart, selectionEnd)); event.preventDefault(); }, { capture: true, once: true })`);
  await value("copied.length = 0");
  await click("#thread .code .copy-code");
  await until(async () => await last() === CODES[0], async () => `${await last()}`);
  expect(await value(`document.querySelectorAll("textarea.unseen-text").length`)).toBe(0);
});

test("a page has it where it is read and where it is written", async () => {
  await value(`Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => { copied.push(text); } } })`);
  await guri.call("POST /wiki/pages", { name: "commands", text: "Run it:\n\n```sh\necho one\n```\n```\n  second\n\n```\n\nDone." }, { person: "emilia" });
  await write("#wiki/commands");
  await has(".wiki .text .copy-code");
  await value("copied.length = 0");
  await click(".wiki .text .copy-code");
  await until(async () => await last() === "echo one", async () => `${await last()}`);

  await click(".mode"); // Edit
  await has(".writer .rubric-fence");
  await value(`document.execCommand = () => {
    const event = new ClipboardEvent("copy", { clipboardData: new DataTransfer(), cancelable: true });
    document.dispatchEvent(event);
    copied.push(event.clipboardData.getData("text/plain"));
    return true;
  }`);
  const over = async (line) => {
    const [x, y] = await value(`(({ x, y, height }) => [x + 80, y + height / 2])([...document.querySelectorAll(".writer .rubric-fence")][${line}].getBoundingClientRect())`);
    for (const more of [0, 5, 10]) await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + more, y });
    return value('document.querySelectorAll(".rubric-copy-code:popover-open").length');
  };
  expect(await over(1)).toBe(1); // the mouse goes on, and the button stays
  await click(".rubric-copy-code");
  await until(async () => await last() === "echo one", async () => JSON.stringify(await last()));
  expect(await over(4)).toBe(1);
  await click(".rubric-copy-code");
  await until(async () => await last() === "  second", async () => JSON.stringify(await last()));
  expect(errors).toEqual([]);
});
