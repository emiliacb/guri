/** Search on a phone, which opens from its button over all the page and goes back to it. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, close, errors, gone, has, login, open, opens, still, tap, value } = createBrowser(guri);
const boxOf = (selector) => value(`(({ left, top, width, height }) => [left, top, width, height].map(Math.round))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`);
const moves = 'document.querySelector(".search").getAnimations({ subtree: true }).filter((one) => one instanceof CSSTransition)';
const isOpen = (is) => until(() => value(`document.querySelector(".search").hasAttribute("data-open") === ${is}`), is ? "it opens" : "it closes");
/** Stops what moves at a part of its time. */
const stopAt = (part) => value(`for (const one of ${moves}) { one.pause(); one.currentTime = one.effect.getComputedTiming().endTime * ${part}; }`);
const goOn = () => value(`for (const one of ${moves}) one.play()`);
const slowly = (playbackRate) => cdp("Animation.setPlaybackRate", { playbackRate });
const ICON = ".search .seek > .icon";

setDefaultTimeout(20_000);
beforeAll(async () => {
  for (const name of ["sales", "design"]) guri.create(name, "emilia");
  await open();
  await login();
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });
  await gone("#left");
}, 30_000);
afterAll(close);

test("it opens from its button over all the page, turns around halfway and goes back to it, and only slides and fades", async () => {
  await still();
  const closed = await boxOf(ICON);
  await slowly(0.01);
  await tap("#header .search");
  await isOpen(true);
  expect(await value(`Math.max(...${moves}.map((one) => one.effect.getComputedTiming().endTime)) < 300`)).toBe(true);
  expect(await value(`[...new Set(${moves}.map((one) => one.transitionProperty))].sort()`)).toEqual(["opacity", "transform"]);
  await stopAt(0);
  expect(await boxOf(ICON)).toEqual(closed);
  const list = await boxOf(".search .options");
  await stopAt(0.3);
  const halfway = await boxOf(ICON);
  expect(halfway[0]).toBeLessThan(closed[0]);
  await value('document.querySelector(".leave").click()');
  await isOpen(false);
  await stopAt(0);
  expect(await boxOf(ICON)).toEqual(halfway);
  await slowly(1);
  await goOn();
  await gone(".search .options");
  expect(await boxOf(ICON)).toEqual(closed);

  await tap("#header .search");
  await has(".search .option", "sales");
  await still();
  expect((await boxOf(".search .options")).slice(2)).toEqual(list.slice(2)); // it had its size from the start
  expect(await boxOf(".search")).toEqual([0, 0, 390, 760]);
  await cdp("Input.insertText", { text: "sal" });
  await gone(".search .option", "design");
  await tap(".search .leave");
  await gone(".search .options");
  expect(await boxOf(ICON)).toEqual(closed);
});

test("what is chosen opens, and the field goes to where its button is now", async () => {
  await tap("#header .search");
  await tap(".search .option", "sales");
  await isOpen(false);
  await opens("#sales");
  await gone(".search .options");
  await still();
  const there = await boxOf(ICON);
  await value("location.hash = ''");
  await has(".home");
  await tap("#header .search");
  await has(".search .option", "sales");
  await still();
  await slowly(0.01);
  await tap(".search .option", "sales");
  await isOpen(false);
  await until(() => value('Boolean(document.querySelector("#header .more").checkVisibility())'), "the header is of the channel");
  await stopAt(0.999);
  expect(await boxOf(ICON)).toEqual(there);
  await slowly(1);
  await goOn();
  await gone(".search .options");
});

test("with less motion it only fades", async () => {
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await still();
  await slowly(0.01);
  await tap("#header .search");
  await isOpen(true);
  expect(await value(`[...new Set(${moves}.map((one) => one.transitionProperty))]`)).toEqual(["opacity"]);
  await value('document.querySelector(".leave").click()');
  await isOpen(false);
  expect(await value(`[getComputedStyle(document.querySelector(".search")).opacity, ${moves}.length > 0]`)).toEqual(["1", true]); // its parts fade, and not at once
  await slowly(1);
  await goOn();
  await gone(".search .options");
  await cdp("Emulation.setEmulatedMedia", { features: [] });
  expect(errors).toEqual([]);
});
