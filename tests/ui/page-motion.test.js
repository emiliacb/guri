/** What moves in the browser: only what changed, not with the keys, and from where it is if it changes again halfway. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, mouse, open, opens, press, still, value, write } = createBrowser(guri);

/** Starts to write down what begins to move, but for the buttons. */
const watch = () => value(`(() => {
  globalThis.moved = [];
  const { animate } = Element.prototype.animate.first ? { animate: Element.prototype.animate.first } : Element.prototype;
  Element.prototype.animate = Object.assign(function (...given) { moved.push(this.id || this.textContent); return animate.apply(this, given); }, { first: animate });
})()`);
const moved = () => value("moved");
const slowly = (playbackRate) => cdp("Animation.setPlaybackRate", { playbackRate });
const at = (selector, side = "left") => value(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().${side}`);
/** Clicks without waiting for what moves. */
async function clickNow(selector, text = "") {
  const place = await value(`(() => { const { x, y, width, height } = [...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.checkVisibility() && one.textContent.includes(${JSON.stringify(text)})).getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, place);
}
const button = (side) => `#header [aria-label$="the ${side} sidebar"]`;

setDefaultTimeout(20_000);
beforeAll(async () => {
  for (const name of ["sales", "ideas", "terminal/trip", "terminal/food"]) guri.create(name, "emilia");
  await open();
  await login();
  await cdp("Animation.enable");
  await cdp("Page.enable");
  await write("#sales");
  await opens("#sales");
  await click("#where"); // the mouse was the last one
}, 30_000);
afterAll(close);

test("a sidebar slides with its button, turns around halfway and leaves what is below it free", async () => {
  await slowly(0.05);
  await clickNow(button("left"));
  await until(async () => await at("#left") < -20, "it leaves");
  expect(await at("#conversation")).toBe(0);
  await value('(() => { const [moving] = document.querySelector("#left").getAnimations(); moving.pause(); return moving.ready.then(() => 1); })()');
  const halfway = await at("#left");
  await clickNow(button("left"));
  await until(() => value('!document.querySelector("#left").inert'), "it comes back");
  expect(await value('new DOMMatrix(document.querySelector("#left").getAnimations()[0].effect.getKeyframes()[0].transform).e')).toBeCloseTo(halfway, 0);
  await clickNow(button("left"));
  await until(() => value('document.querySelector("#left").inert'), "it leaves again");
  expect(await value('document.querySelector("#left").contains(document.elementFromPoint(5, 300))')).toBe(false);
  await slowly(1);
  await gone("#left");
  await click(button("left"));
  await still();
  expect(await at("#left")).toBe(0);
});

test("a sidebar is there at once with the keys, and when the page is loaded", async () => {
  await watch();
  for (const isSeen of [false, true]) {
    await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "b", code: "KeyB", windowsVirtualKeyCode: 66, modifiers: 4 });
    await (isSeen ? has : gone)("#left");
  }
  expect(await moved()).toEqual([]);
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: "globalThis.early = 0; const { animate } = Element.prototype; Element.prototype.animate = function (...given) { early++; return animate.apply(this, given); };" });
  await cdp("Page.reload");
  await has("#left .row", "sales");
  await Bun.sleep(300);
  expect(await value("early")).toBe(0);
});

test("nothing failed in the page", () => expect(errors).toEqual([]));
