/** The bar over the field: where the place and the computer of the next message are chosen, in the page and on a phone. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addPlugin, createData, createGateway, until } from "../setup.js";

const dir = createData();
addPlugin(dir, "far", 'export const run = () => ({ output: "", errors: "", code: 0 }); export const place = () => ({ text: "far", commands: "far away" });', {
  "host/far/run": { function: "run", title: "Far server", help: "run it far" }, "host/far/place": { function: "place", help: "how far is" },
});
const guri = createGateway(dir);
const { cdp, click, close, errors, gone, has, login, open, opens, press, still, value, write } = createBrowser(guri);
const LONG = "a very long name of a channel for the plans of the whole year";

async function shot(name) {
  if (!process.env.SHOTS) return;
  for (const theme of ["light", "dark"]) {
    await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
    await still();
    await Bun.sleep(250);
    await Bun.write(`${process.env.SHOTS}/${name}-${theme}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
  }
}
const type = (text) => cdp("Input.insertText", { text });
const clear = () => value('document.querySelector("#field").value = ""; document.querySelector("#field").dispatchEvent(new Event("input", { bubbles: true }))');
const isComputer = (seen) => until(async () => await value('document.querySelector("#where .host").checkVisibility()') === seen, `the computer ${seen ? "is" : "is not"} seen`);
/** Where the bar and the text of a chooser are. */
const boxes = (which) => value(`(() => { const box = (node) => { const { x, y, width, height } = node.getBoundingClientRect(); return [x, y, width, height].map(Math.round); }; return { bar: box(document.querySelector("#where")), name: box(document.querySelector("#where .${which}")), text: box(document.querySelector("#where .${which}").said).slice(0, 2), field: document.activeElement.matches(".over .small") ? box(document.activeElement)[0] : undefined }; })()`);

beforeAll(async () => {
  for (const path of ["sales", LONG]) guri.create(path, "emilia");
  guri.join("@ana", "emilia");
  await open();
  await login();
}, 60_000);
afterAll(async () => {
  await close();
  guri.close();
});

test("the computer is only there while an agent is going to work", async () => {
  await isComputer(false); // no place is chosen
  await shot("home");
  await write("#sales");
  await opens("#sales");
  await isComputer(false);
  await shot("channel");
  const { name } = await boxes("place");
  await type("ask @guri");
  await isComputer(true);
  expect((await boxes("place")).name).toEqual(name);
  await clear();
  await isComputer(false);
  guri.attention.setLevel("guri", guri.channelId("sales"), "all");
  guri.onChange();
  await isComputer(true);
  guri.attention.setLevel("guri", guri.channelId("sales"), "mentions");
  guri.onChange();
  await isComputer(false);
  await write("@ana");
  await opens("ana");
  await isComputer(false);
  await write("@guri");
  await opens("guri");
  await isComputer(true);
}, 60_000);

async function opensInPlace(prefix) {
  await shot(`${prefix}closed`);
  for (const [which, name] of [["place", "guri"], ["host", "Auto: Far server"]]) {
    const before = await boxes(which);
    await click(`#where .${which}`);
    await has(".places .option");
    await still();
    const after = await boxes(which);
    expect(after).toEqual({ ...before, field: before.text[0] });
    expect(await value("document.activeElement.value")).toBe(name);
    expect(await value('Math.round(document.querySelector(".places").getBoundingClientRect().bottom)')).toBe(after.bar[1]);
    await shot(`${prefix}open-${which}`);
    await press("Escape");
    await until(() => value('!document.querySelector("#where [aria-expanded]")'), "it is closed");
  }
}

test("each one is written in its place, and its list goes up from the bar", () => opensInPlace(""), 60_000);

test("the field has four round corners, its place has its icon, and the messages are cut at the bar without fading", async () => {
  for (let i = 0; i < 40; i++) guri.send(`line ${i}`, { channel: guri.channelId("sales"), author: "emilia" });
  await write("#sales");
  await opens("#sales");
  await has("#thread .message", "line 39");
  await value('document.querySelector("#scroll").scrollTop = 200'); // there are messages below
  await still();
  const { corners, scrolled, bar, faded, painted } = await value(`(() => {
    const styleOf = (selector, part) => getComputedStyle(document.querySelector(selector), part);
    const box = styleOf("#box");
    return {
      corners: ["TopLeft", "TopRight", "BottomRight", "BottomLeft"].map((corner) => parseFloat(box[\`border\${corner}Radius\`])),
      scrolled: document.querySelector("#scroll").getBoundingClientRect().bottom, bar: document.querySelector("#where").getBoundingClientRect().top,
      faded: styleOf("#scroll").getPropertyValue("--fade-end"),
      painted: ["#view", "footer", "#where"].flatMap((selector) => [undefined, "::before", "::after"].map((part) => styleOf(selector, part).backgroundImage)).filter((image) => image !== "none"),
    };
  })()`);
  expect(Math.min(...corners)).toBeGreaterThan(8);
  expect(new Set(corners).size).toBe(1);
  expect([scrolled, faded, painted]).toEqual([bar, "0px", []]);

  const sign = () => value('(({ style, offsetWidth, offsetHeight }) => [style.getPropertyValue("--icon"), offsetWidth, offsetHeight])(document.querySelector("#where .place .sign .icon"))');
  const closed = await sign();
  expect(closed).toEqual([expect.stringContaining("/hash.svg"), 14, 14]);
  await click("#where .place");
  await has(".places .option");
  expect(await sign()).toEqual(closed); // the name is written after it
  await press("Escape");
}, 60_000);

test("on a phone the list comes in a sheet, whole until its field is touched, also with a long name", async () => {
  await write(`#'${LONG}'`);
  await opens(`#${LONG}`);
  await type("@guri go");
  await isComputer(true);
  await shot("long");
  await clear();
  await write("@guri");
  await opens("guri");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await until(() => value("document.documentElement.scrollWidth === 390 && !document.querySelector('#left').offsetWidth"), "it is a phone");
  for (const [which, title, name] of [["place", "Choose a place", "Guri"], ["host", "Where it runs", "Auto"]]) {
    const before = await boxes(which);
    await click(`#where .${which}`);
    await has(".sheet.places h2", title);
    await has(".sheet.places [aria-selected=true]", name);
    await still();
    expect(await boxes(which)).toEqual(before);
    expect(await value('document.activeElement.matches("input, #field")')).toBe(false); // so there is no keyboard
    expect(await value('(({ left, right, bottom }) => [left, right, bottom])(document.querySelector(".sheet.places").getBoundingClientRect())')).toEqual([0, 390, 844]);
    expect(await value('document.querySelector(".sheet.places .seek").checkVisibility()')).toBe(which === "place");
    await shot(`phone-open-${which}`);
    await press("Escape");
    await gone(".sheet.places");
  }
  await click("#where .place");
  await click(".sheet.places input");
  await type("sa");
  await click(".sheet.places .option", "sales");
  await opens("#sales");
  expect(errors).toEqual([]);
}, 60_000);
