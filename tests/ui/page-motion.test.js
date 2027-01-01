/** What moves in the browser: only what changed, not with the keys, and from where it is if it changes again halfway. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { MAIN, createBrowser } from "../browser.js";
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
const FROZEN = 0.00001; // nothing moves, however slow the computer is, and what starts is there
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
  await slowly(FROZEN);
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
  await slowly(FROZEN);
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
    await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "b", code: "KeyB", windowsVirtualKeyCode: 66, modifiers: MAIN });
    await (isSeen ? has : gone)("#left");
  }
  expect(await moved()).toEqual([]);
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: "globalThis.early = 0; const { animate } = Element.prototype; Element.prototype.animate = function (...given) { early++; return animate.apply(this, given); };" });
  await cdp("Page.reload");
  await has("#left .row", "sales");
  await Bun.sleep(300);
  expect(await value("early")).toBe(0);
});

/** Runs code in the page with a clock of its own, so a slow computer does not count: `frames()` goes on for some milliseconds, and says each frame. */
const inClock = (code) => value(`(async () => {
  const real = requestAnimationFrame;
  const start = performance.now();
  let next = [];
  globalThis.requestAnimationFrame = (run) => next.push(run);
  async function frames(ms, step, each) {
    for (let now = 0; now < ms; now += step) {
      await new Promise((done) => setTimeout(done));
      for (const run of next.splice(0)) run(start + now);
      each(now);
    }
  }
  try { ${code} } finally {
    globalThis.requestAnimationFrame = real;
    next.forEach((run) => real(run));
  }
})()`);

test("what a channel has inside pushes the parts below it, which turn around halfway", async () => {
  await still();
  const tops = await inClock(`
    const below = document.querySelector(".part-of:has([aria-label='Direct messages'])"), seen = [];
    const press = () => document.querySelector("#left .turn").click();
    press();
    await frames(2_000, 16, () => {
      seen.push(below.getBoundingClientRect().top);
      if (seen.at(-1) > seen[0] + 20 && !seen.turned) seen.turned = press() ?? true;
    });
    return seen;
  `);
  const steps = tops.slice(1).map((top, i) => Math.abs(top - tops[i]));
  expect(Math.max(...tops)).toBeLessThan(tops[0] + 60); // it never got to the end
  const turn = tops.findIndex((top) => top > tops[0] + 20);
  expect(tops[turn + 1]).toBeGreaterThan(tops[0] + 1); // it turns from where it is
  expect(Math.max(...steps)).toBeLessThan(30); // and nothing jumped: the most that --ease-out goes in a frame is 28
  expect(tops.at(-1)).toBeCloseTo(tops[0], 0);
});

test("what opens in the sidebar takes 160 ms at most, and what closes 120", async () => {
  await click("#thread"); // with the keys nothing moves
  await still();
  /** Presses it. Says if it was open, how long the parts move and the longest move of a row. */
  const folds = (selector) => inClock(`
    const parts = () => [...document.querySelectorAll("#left .part-of")].map((one) => [one.getBoundingClientRect().top, one.querySelector(".part-body")?.offsetHeight]).join();
    const button = document.querySelector(${JSON.stringify(selector)});
    const wasOpen = button.ariaExpanded === "true";
    let first, last, before = parts(), rows = 0;
    button.click();
    await frames(600, 10, (now) => {
      for (const one of document.querySelector("#left").getAnimations({ subtree: true })) if (one.constructor === Animation) rows = Math.max(rows, one.effect.getTiming().duration);
      const after = parts();
      if (after !== before) [first, last, before] = [first ?? now, now, after];
    });
    return { wasOpen, moves: last - first, rows };
  `);
  for (const selector of ['#left [aria-label="Channels"]', '#left .row [aria-label="What is inside"]']) {
    const both = [await folds(selector)];
    await still();
    both.push(await folds(selector));
    await still();
    expect(both.map(({ wasOpen }) => wasOpen).sort()).toEqual([false, true]);
    for (const { wasOpen, moves, rows } of both) {
      expect(moves).toBeGreaterThan(50);
      expect(Math.max(moves, rows)).toBeLessThanOrEqual(wasOpen ? 120 : 160);
    }
  }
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

/** The box of Search, with its width and its height: how it is now, or at that part of the time that it takes to open or to close, where it stays. */
const search = (part) => value(`(() => {
  const box = document.querySelector(".search");
  const moves = box.getAnimations().find((one) => one.transitionProperty === "--open");
  if (${part} !== undefined) for (const one of box.getAnimations()) { one.pause(); one.currentTime = one.effect.getTiming().duration * ${part}; }
  const { width, height, right } = box.getBoundingClientRect();
  return { size: [width, height], right: Math.round(right), lasts: moves?.effect.getTiming().duration };
})()`);
const goesOn = () => value('document.querySelector(".search").getAnimations().forEach((one) => one.play())');
const isBetween = (now, field, panel, least = 0) => now.size.every((size, i) => size > field.size[i] + least * (panel.size[i] - field.size[i]) && size < panel.size[i] - least * (panel.size[i] - field.size[i]));
const command = async (key, code, modifiers = 0) => { for (const type of ["rawKeyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code, modifiers }); };
const openSearch = { mouse: () => clickNow("#header .find"), keys: () => command("k", 75, MAIN) };
const escape = () => command("Escape", 27);

for (const how of ["mouse", "keys"]) test(`the field of Search grows from its place with the ${how}, has the letters that are typed at once, and turns around halfway`, async () => {
  await still();
  const field = await search();
  await value('void (window.field = document.querySelector(".search input"))');
  await openSearch[how]();
  await cdp("Input.insertText", { text: "sal" });
  await has(".search .option", "sales");
  await still();
  const panel = await search();
  expect(await value('[document.activeElement === window.field, window.field.value, window.field.ariaExpanded]')).toEqual([true, "sal", "true"]);
  expect([panel.right, panel.size[0]]).toEqual([field.right, 520]);

  await slowly(0.1); // so a slow computer sees it too
  await escape();
  await until(async () => (await search()).lasts === 160, "it closes");
  const closing = await search(0.5);
  expect([isBetween(closing, field, panel, 0.15), closing.right]).toEqual([true, field.right]);
  expect(await value('getComputedStyle(document.querySelector(".search .options")).pointerEvents')).toBe("none"); // the second click of a double one does nothing
  await slowly(FROZEN); // how tall it will be changes a pixel on the way, and then it goes on from where it is by then
  await openSearch[how]();
  await until(async () => (await search()).lasts > 160, "it opens again");
  const again = await search(0);
  expect(again.size.map(Math.round)).toEqual(closing.size.map(Math.round)); // from where it was
  await slowly(1);
  await goesOn();
  await until(async () => !(await search()).lasts, "it is open again");
  await clickNow("#thread");
  await gone(".places");
  expect(await search()).toEqual(field);
  expect(await value('[document.querySelector(".search input") === window.field, window.field.value, window.field.ariaExpanded]')).toEqual([true, "", "false"]);
});

test("at half of the time to open, Search is between its field and its panel", async () => {
  const field = await search();
  await slowly(0.1);
  await openSearch.keys();
  await until(async () => (await search()).lasts === 240, "it opens");
  const opening = await search(0.5);
  await slowly(1);
  await goesOn();
  await still();
  expect([isBetween(opening, field, await search(), 0.15), opening.right]).toEqual([true, field.right]);
  await escape();
  await gone(".places");
});

test("with less motion Search only fades", async () => {
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await still();
  await openSearch.keys();
  await has(".search .option", "sales");
  expect((await search()).size[0]).toBe(520);
  await cdp("Emulation.setEmulatedMedia", { features: [] });
  await escape();
  await gone(".places");
});

test("nothing failed in the page", () => expect(errors).toEqual([]));
