/** What fails while a screen is drawn, with a copy of the screen that fails when a test says it. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBrowser } from "../browser.js";
import { ROOT, createGateway, until } from "../setup.js";

const guri = createGateway();
const page = createBrowser(guri);

/** Puts a copy of a screen in the folder of the data, with something more written after a text of its files. */
function copyWith(name, changes) {
  const folder = join(guri.dir, "plugins", name);
  cpSync(join(ROOT, "plugins", name), folder, { recursive: true });
  for (const [file, after, code] of changes) {
    const text = readFileSync(join(folder, file), "utf8");
    if (text.split(after).length !== 2) throw new Error(`${file} does not have ${after} once`);
    writeFileSync(join(folder, file), text.replace(after, () => after + code));
  }
}

setDefaultTimeout(60_000);
beforeAll(async () => {
  copyWith("wui", [
    ["markdown.js", "export function messageNodes(app, { text, images = {}, sticker }, previews, parse = parseMarkdown) {\n", 'if (text.includes("BAD") || (text.includes("ONCE") && !globalThis.failed && (globalThis.failed = true))) throw new Error("bad format");\n'],
    ["sidebar.js", "    update(now) {\n", 'if (globalThis.breaks) throw new Error("no rows");\n'],
  ]);
  guri.create("sales", "emilia");
  await page.open();
  await page.login();
  await page.write("#sales");
  await page.opens("sales");
});
afterAll(page.close);

const texts = () => page.value('[...document.querySelectorAll(".message .text")].map((one) => one.innerHTML.replaceAll(\' class=""\', "")).join("|")');

test("in the page, a message that cannot be formatted is its plain text, and the others are formatted", async () => {
  await page.write("**one**");
  await page.write("**BAD** <b>two</b>");
  await page.write("**three**");
  await page.has(".message .text", "three");
  expect(await texts()).toMatch(/<strong>one<\/strong>.*\|\*\*BAD\*\* &lt;b&gt;two&lt;\/b&gt;\|.*<strong>three<\/strong>/);
  expect(await page.value('document.querySelectorAll(".toast").length')).toBe(0);
});

test("what failed once is drawn whole the next time", async () => {
  await page.write("**ONCE**");
  await page.write("next");
  await until(async () => (await texts()).includes("<strong>ONCE</strong>"), "it is formatted");
  expect(await page.value("globalThis.failed")).toBe(true);
});

test("a sidebar that fails leaves the conversation, and says it once", async () => {
  await page.value("globalThis.breaks = true");
  guri.create("other", "emilia");
  await page.has(".toast", "Something broke in the sidebars: no rows");
  await page.write("still here"); // which takes the notice away
  await page.has(".message .text", "still here");
  await page.gone(".toast");
  await page.value("globalThis.breaks = false");
  await page.write("back");
  await until(async () => (await page.rows("left")).includes("other"), "the sidebar has the new channel");
  expect(page.errors).toEqual([]);
});
