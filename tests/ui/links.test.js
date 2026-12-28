/** A link has the colour of the text, a little stronger than what is around it, and a quiet line under it, so it is known without the mouse. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { PRESETS, contrast, paletteOf } from "../../src/palette.js";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const TEXT = ["## About [[Prices]]", "", "See [[Prices]], [[Nowhere]] and [the web](https://example.com).", "", "- in a list [[Prices]]", "", "> quoted [[Prices]]", "", "**bold [[Prices]]**"].join("\n");

const guri = createGateway();
const { cdp, click, close, login, open, opens, press, value, write } = createBrowser(guri);

beforeAll(async () => {
  await guri.call("POST /wiki/pages", { name: "prices", text: "Cheap." }, { person: "emilia" });
  await guri.call("POST /wiki/pages", { name: "links", text: TEXT }, { person: "emilia" });
  await open();
  await login();
  await write("#wiki/links");
  await opens("Links");
}, 30_000);

afterAll(close);

const links = () => value(`[...document.querySelectorAll(".wiki .text :is(.page-link, a)")].map((link) => {
  const { color, textDecorationLine, cursor } = getComputedStyle(link);
  return { words: link.textContent, inside: link.parentElement.closest("h2, li, blockquote, strong, p")?.localName, color, around: getComputedStyle(link.parentElement).color, line: textDecorationLine, cursor };
})`);

for (const scheme of ["light", "dark"]) {
  test(`in the ${scheme} theme a link is told from its text, and both can be read`, async () => {
    for (const { name, colors } of PRESETS) {
      const { s4: back, link, read, faint } = paletteOf(colors)[scheme];
      for (const color of [link, read, faint]) expect(contrast(color, back), name).toBeGreaterThanOrEqual(4.5);
      expect(contrast(link, read), name).toBeGreaterThanOrEqual(1.3); // its line says it too, so this only has to help
    }
    const { text, link: strong, read, faint } = paletteOf()[scheme];

    await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
    await until(async () => (await links())?.length === 7 && await value('Boolean(document.querySelector(".wiki .text .page-link.missing"))'), "the links of the page, and which pages there are");
    const rgb = (hex) => `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(", ")})`;
    for (const link of await links()) {
      expect(link).toMatchObject({ line: "underline", cursor: "pointer", color: rgb(link.words === "Nowhere" ? faint : strong), around: rgb(link.inside === "h2" ? text : read) });
    }
  });
}

test("the mouse over a link makes its line stronger", async () => {
  const line = () => value('getComputedStyle(document.querySelector(".wiki .text li .page-link")).textDecorationColor');
  const quiet = await line();
  const at = await value(`(() => { const { x, y, width, height } = document.querySelector(".wiki .text li .page-link").getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`);
  await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
  await until(async () => await line() !== quiet, "stronger");
  expect((await links()).map(({ line }) => line)).toEqual(Array(7).fill("underline"));
});

test("while the page is written, its links look the same", async () => {
  await click(".mode");
  const written = () => value(`[...document.querySelectorAll(".writer .rubric-link:not(.rubric-missing)")].map((link) => getComputedStyle(link).color)`);
  await until(async () => (await written())?.length > 0, "the links of the writer");
  expect(new Set(await written())).toEqual(new Set([await value('getComputedStyle(document.querySelector(".writer .rubric-link")).getPropertyValue("color")')]));
  await click(".mode");
});

test("the link that the keys are on has its line too, in a page and in a message", async () => {
  const lined = (selector) => until(() => value(`(() => {
    const link = document.querySelector(${JSON.stringify(selector)});
    return Boolean(link) && getComputedStyle(link).textDecorationLine === "underline" && getComputedStyle(link).textDecorationColor === getComputedStyle(link).color;
  })()`), `the line of ${selector}`);
  await until(async () => { await press("ArrowDown"); return value('Boolean(document.querySelector(".wiki .page-link.chosen"))'); }, "a link is chosen");
  await lined(".wiki .page-link.chosen");
  guri.send("see [the web](https://example.com)", { channel: guri.create("sales", "emilia"), author: "emilia" });
  await click("#left .row .open", "sales");
  await opens("#sales");
  await until(() => value('Boolean(document.querySelector("#thread .text a"))'), "the message");
  await press("Tab");
  await value('document.querySelector("#thread .text a").focus()');
  await lined("#thread .text a:focus-visible");
});
