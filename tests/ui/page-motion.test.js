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
  expect(await at("#conversation")).toBe(8); // the frame
  await value('(() => { const [moving] = document.querySelector("#left").getAnimations(); moving.pause(); return moving.ready.then(() => 1); })()');
  const halfway = await at("#left");
  await clickNow(button("left"));
  await until(() => value('!document.querySelector("#left").inert'), "it comes back");
  expect(await value('new DOMMatrix(document.querySelector("#left").getAnimations()[0].effect.getKeyframes()[0].transform).e')).toBeCloseTo(halfway - 8, 0);
  await clickNow(button("left"));
  await until(() => value('document.querySelector("#left").inert'), "it leaves again");
  expect(await value('document.querySelector("#left").contains(document.elementFromPoint(5, 300))')).toBe(false);
  await slowly(1);
  await gone("#left");
  await click(button("left"));
  await still();
  expect(await at("#left")).toBe(8);
});

test("what is between the sidebars goes along with them, without being laid out again while it moves", async () => {
  await still();
  const seen = () => value('["#header h1", "#thread", "#box"].map((one) => document.querySelector(one).getBoundingClientRect().left)');
  const width = () => value('document.querySelector("#thread").offsetWidth');
  const before = await seen();
  await slowly(0.001);
  await clickNow(button("left"));
  await until(() => value('document.querySelector("#left").inert'), "it leaves");
  const wide = await width();
  for (const [i, left] of (await seen()).entries()) expect(left).toBeCloseTo(before[i], 0); // nothing jumped
  await slowly(1);
  await still();
  const after = await seen();
  expect(after[0]).toBeLessThan(before[0]);
  expect(await width()).toBe(wide);
  await click(button("left"));
  await still();
  expect(await seen()).toEqual(before);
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

test("what a channel has inside pushes the parts below it, which turn around halfway", async () => {
  await still();
  const tops = await value(`new Promise((done) => {
    const below = document.querySelector(".part-of:has([aria-label='Direct messages'])"), seen = [];
    const press = () => document.querySelector("#left .turn").click();
    press();
    (function look() {
      seen.push(below.getBoundingClientRect().top);
      if (seen.at(-1) > seen[0] + 20 && !seen.turned) seen.turned = press() ?? true;
      if (seen.length < 120) requestAnimationFrame(look);
      else done(seen);
    })();
  })`);
  const steps = tops.slice(1).map((top, i) => Math.abs(top - tops[i]));
  expect(Math.max(...tops)).toBeLessThan(tops[0] + 60); // it never got to the end
  expect(Math.max(...steps)).toBeLessThan(25); // and nothing jumped
  expect(tops.at(-1)).toBeCloseTo(tops[0], 0);
});

test("a new channel moves the ones below it, and not what is only drawn again", async () => {
  await watch();
  guri.dispatch({ channel: guri.channelId("ideas"), author: "ana", content: { text: "something new" } });
  await has("#left .row.unseen", "ideas");
  await clickNow("#left .row .open", "ideas");
  await opens("#ideas");
  expect(await moved()).toEqual([]);
  await guri.call("POST /channels", { channel: "launch" }, { person: "emilia" });
  await has("#left .row", "launch");
  expect(await moved()).toContain("launch");
  expect(await moved()).not.toContain("ideas");
});

test("with less motion a sidebar only comes and goes", async () => {
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await still();
  await watch();
  for (const isSeen of [false, true]) {
    await click(button("left"));
    await (isSeen ? has : gone)("#left");
  }
  expect(await moved()).toEqual([]);
  await cdp("Emulation.setEmulatedMedia", { features: [] });
});

test("with less motion a new channel only fades, and with the keys it is there at once", async () => {
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await still();
  await slowly(0.05);
  await watch();
  await guri.call("POST /channels", { channel: "music" }, { person: "emilia" });
  await has("#left .row", "music");
  expect(await moved()).toEqual(["music"]);
  await slowly(1);
  await cdp("Emulation.setEmulatedMedia", { features: [] });
  await press("ArrowLeft");
  await watch();
  await guri.call("POST /channels", { channel: "news" }, { person: "emilia" });
  await has("#left .row", "news");
  expect(await moved()).toEqual([]);
});

test("nothing failed in the page", () => expect(errors).toEqual([]));
