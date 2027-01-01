/** What the addresses of a page show in the browser, where it is written and where it is read. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { MAIN, createBrowser } from "../browser.js";
import { addPreviews, asked, at } from "../previews.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, open, unfold, value } = createBrowser(guri);
const mode = async (name) => {
  await click("#header .more");
  await click(".menu .item", name);
  await gone(".menu");
};
const page = async (name, text) => {
  await guri.call("POST /wiki/pages", { name, text }, { person: "emilia" });
  await click("#left .row .open", name[0].toUpperCase() + name.slice(1));
  await has(".wiki h1", name[0].toUpperCase() + name.slice(1));
};
const CARDS = '[...document.querySelectorAll(".part .rubric-card")].filter((one) => one.checkVisibility()).map(({ shadowRoot }) => shadowRoot.textContent)';
const PICTURES = '[...document.querySelectorAll(".part .rubric img")].filter((one) => one.checkVisibility() && one.complete && one.naturalWidth).map(({ width, height }) => Math.round(width / height * 100) / 100)';
const shows = (expression, wanted, ms) => {
  let seen;
  return until(async () => JSON.stringify(seen = await value(expression)) === JSON.stringify(wanted), () => `${JSON.stringify(wanted)}, and not ${JSON.stringify(seen)}`, ms);
};

beforeAll(async () => {
  addPreviews(guri);
  await guri.call("POST /wiki/pages", { name: "first", text: "nothing" }, { person: "emilia" });
  await open();
  await login();
  await unfold("Wiki");
  await click("#left .row .open", "First");
}, 30_000);
afterAll(close);

test("an address alone is a text, one with words is a link, and only ![words](address) shows something", async () => {
  await page("plain", `${at("/card/16-9.png")}\n\n[words](${at("/card/16-9.png")}) and www.example.com`);
  await has(".part .text a", "words");
  for (const how of ["Preview", "Live preview", "Source"]) {
    await mode(how);
    expect(await value(CARDS)).toEqual([]);
  }
  await mode("Preview");
  expect(await value('document.querySelectorAll(".part .text a").length')).toBe(1);
  expect(asked).toEqual([]);
});

test("a page and its pictures are seen the same where it is written and where it is read, and asked once", async () => {
  const names = ["16-9.png", "9-16.png", "wide.png", "tall.png", "moving.gif", "still.avif", "letters.svg", "script.svg"];
  await page("tomatoes", [`Before ![the pot](${at("/card/16-9.png")}) after`, `![](${at("/video")})`, ...names.map((name) => `![${name}](${at(`/file/${name}`)})`)].join("\n\n"));
  const cards = ["Tomatoesin a pot", "Grow"];
  await shows(CARDS, cards);
  await shows(`${PICTURES}.length`, names.length);
  const sizes = await value(PICTURES);
  expect(sizes.slice(0, 2)).toEqual([1.78, 0.56]);
  expect(await value('document.querySelector(".part .text a.preview").href')).toBe(at("/card/16-9.png"));
  expect(await value('document.querySelector(".part .text .rubric-card").shadowRoot.querySelector("img").src')).toMatch(/^blob:/);
  await mode("Live preview");
  await shows(CARDS, cards);
  await shows(PICTURES, sizes);
  expect(asked.filter(({ path }) => path === "/card/16-9.png")).toHaveLength(1);
  expect(await value("document.title")).not.toContain("a script ran");
  await mode("Preview");
});

test("what does not answer is a link and nothing else", async () => {
  await page("gone", `![the words](${at("/nowhere")}) and ![inside](http://127.0.0.1:1/)`);
  await until(() => asked.some(({ path }) => path === "/nowhere"), "it is asked");
  for (const how of ["Preview", "Live preview"]) {
    await mode(how);
    await shows(CARDS, []);
    expect(await value(PICTURES)).toEqual([]);
  }
  await mode("Preview");
  expect(await value('[...document.querySelectorAll(".part .text a")].map((one) => [one.textContent, one.href, one.className])')).toEqual([["the words", at("/nowhere"), "preview"], ["inside", "http://127.0.0.1:1/", "preview"]]);
});

test("what is erased while a page is written comes back with its pictures, however many came in between", async () => {
  const some = (name, count) => Array.from({ length: count }, (_, i) => `![${i}](${at(`/file/16-9.png?${name}${i}`)})`).join("\n\n");
  const selectAll = () => cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Unidentified", commands: ["selectAll"] });
  await page("many", "nothing yet");
  await mode("Live preview");
  await has(".writer > .rubric", "nothing yet");
  await value('document.querySelector(".writer > .rubric").focus()');
  for (const [name, count] of [["old", 45], ["new", 15]]) {
    await selectAll();
    await cdp("Input.insertText", { text: `${some(name, count)}\n\nthe ${name} end` });
    await shows(`${PICTURES}.length`, count, 30_000);
  }
  for (let i = 0; i < 5 && !await value('document.querySelector(".writer").textContent.includes("the old end")'); i++) await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: MAIN });
  await shows(`${PICTURES}.length`, 45, 30_000);
}, 100_000);

test("a picture that comes after the field stopped waiting is drawn too", async () => {
  await page("late", "nothing yet");
  await mode("Live preview");
  await has(".writer > .rubric", "nothing yet");
  await value('document.querySelector(".writer > .rubric").focus()');
  const read = globalThis.previewsForTests;
  globalThis.previewsForTests = async (of) => { await Bun.sleep(6_000); return read(of); };
  await cdp("Input.insertText", { text: `![late](${at("/file/16-9.png?late")})\n\nand ` });
  await shows(PICTURES, [1.78]);
  globalThis.previewsForTests = read;
}, 30_000);

test("nothing was refused by the page", () => expect(errors).toEqual([]));
