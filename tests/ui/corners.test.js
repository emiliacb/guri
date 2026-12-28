/** What is inside of the field is as far from it above, at the side, below and along the curve of its corners, and the buttons over the conversation on a phone. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { gapOf } from "../corners.js";
import { createDesktop } from "../desktop.js";
import { createGateway } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, open, opens, still, value } = createBrowser(guri);
const SCALE = 8;
const NAMES = '[...document.querySelectorAll("#header :is(button, .search input)")].filter((one) => one.checkVisibility()).map((one) => one.ariaLabel ?? one.className)';
const size = (width, isPhone) => Promise.all([
  cdp("Emulation.setTouchEmulationEnabled", { enabled: isPhone }), cdp("Emulation.setDeviceMetricsOverride", { width, height: 760, deviceScaleFactor: 1, mobile: isPhone }),
]);

beforeAll(async () => {
  guri.create("sales", "emilia");
  await open();
  await login();
  await value('location.hash = "#/channels/sales"');
  await opens("#sales");
}, 30_000);
afterAll(close);

/** The gap between the field and a button of it, at the corner of below and at the one of above. */
async function gaps(button, side) {
  const paint = (on) => value(`(() => {
    const [box, one] = ["#box", "#box ${button}"].map((which) => document.querySelector(which));
    for (const node of [box, one, ...box.querySelectorAll("*")]) node.style.transition = "none";
    box.style.cssText += ${on} ? "border-color: #0f0; background: #000; box-shadow: none" : "";
    one.style.cssText += ${on} ? "background-color: #f00; outline: 0; animation: none" : "";
    for (const node of [...one.children, document.querySelector("#field")]) node.style.visibility = ${on} ? "hidden" : "";
    if (!${on}) for (const node of [box, one]) node.style.cssText = "";
    const { left, right, top, bottom } = box.getBoundingClientRect();
    return { left, right, top, bottom };
  })()`);
  const { left, right, top, bottom } = await paint(true);
  await still();
  const found = [];
  for (const y of [top, bottom - 22]) {
    const { data } = await cdp("Page.captureScreenshot", { clip: { x: side === "right" ? right - 22 : left, y, width: 22, height: 22, scale: SCALE } });
    found.push(gapOf(Buffer.from(data, "base64"), SCALE));
  }
  await paint(false);
  return found;
}

test("the buttons of the field are as far from it all along its corners", async () => {
  for (const [width, isPhone, gap, isRound] of [[1300, false, 7], [700, false, 3], [390, true, 3], [1300, false, 7, true], [390, true, 3, true]]) {
    await size(width, isPhone);
    if (isRound) await value(`(() => { // like a browser that has no corner-shape
      document.documentElement.style.setProperty("--curve", 1);
      const sheet = new CSSStyleSheet();
      sheet.replaceSync("*, ::before, ::after { corner-shape: round !important; }");
      document.adoptedStyleSheets.push(sheet);
    })()`);
    await still();
    for (const [button, side] of [[".send", "right"], ...(isPhone ? [] : [[".add", "left"]])]) for (const [least, most] of await gaps(button, side)) {
      expect([width, button, Math.abs(least - gap) < 0.5, Math.abs(most - gap) < 0.5, least, most]).toEqual([width, button, true, true, least, most]);
    }
    if (isRound) await value('document.documentElement.style.removeProperty("--curve"); document.adoptedStyleSheets.pop(); 0');
  }
});

test("on a phone the dots are between the search and the right sidebar, and their menu is inside of the screen", async () => {
  await size(1300, false);
  await has("#header h1 + .more");
  for (const isPhone of [true, false]) {
    await size(390, isPhone);
    await gone("#left");
    expect((await value(NAMES)).slice(-3)).toEqual(["Search", "What to do with it", "Show the right sidebar"]);
  }
  await click("#header .more");
  await has(".menu .item", "Rename");
  await still();
  const [left, right] = await value('(({ left, right }) => [left, right])(document.querySelector(".menu").getBoundingClientRect())');
  expect([left >= 0, right <= 390]).toEqual([true, true]);
});

test("in the window the corners of the buttons are the ones of the field less what is between them", async () => {
  const desktop = createDesktop(guri);
  await desktop.open();
  await desktop.login();
  await desktop.press("#sales");
  const [box, add, send] = ["box", "add", "send"].map((name) => desktop.nodes().find(({ key }) => key === name));
  expect([add.radius, send.radius, add.h, send.h]).toEqual([box.radius - 8, box.radius - 8, 32, 32]);
  desktop.stop();
});

test("nothing failed in the page", () => expect(errors).toEqual([]));
