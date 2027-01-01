/** What notifies the person further down in the left sidebar of a phone, which waits over the foot of the list. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, close, errors, gone, has, login, open, opens, still, value } = createBrowser(guri);
const ROWS = Array.from({ length: 24 }, (_, i) => `place-${String(i).padStart(2, "0")}`);

const send = (...names) => { for (const name of names) guri.send("look, @emilia", { channel: guri.channelId(name), author: "guri" }); };
const boxOf = (selector) => value(`(({ left, top, right, bottom }) => ({ left, top, right, bottom }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`);
const waiting = () => value('[...document.querySelectorAll(".stack .row")].filter((one) => one.checkVisibility({ visibilityProperty: true })).map((one) => one.querySelector(".name").textContent)');
const scrollTo = (top) => value(`document.querySelector("#left .list").scrollTop = ${top}`);
const isOpen = () => value('Boolean(document.querySelector(".stack.open"))');

async function tapAt(x, y) {
  await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
async function tap(selector) {
  await still();
  const { left, right, top, bottom } = await boxOf(selector);
  await tapAt((left + right) / 2, (top + bottom) / 2);
}
async function openSide() {
  await tap('#header [aria-label="Show the left sidebar"]');
  await until(async () => await value('document.querySelector("#left").checkVisibility()') && Math.round((await boxOf("#left")).left) === 0, "the drawer is in its place");
}
const FRONT = ".stack .row:last-child";
const opensFan = async () => {
  await tap(FRONT);
  await until(isOpen, "the fan is open");
};

setDefaultTimeout(20_000);
beforeAll(async () => {
  for (const name of ROWS) {
    guri.create(name, "emilia");
    guri.join(name, "guri");
  }
  await open();
  await login();
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 780, deviceScaleFactor: 2, mobile: true });
  await gone("#left");
  send("place-01", "place-15", "place-18", "place-22");
  await openSide();
}, 30_000);
afterAll(close);

test("what notifies and is further down waits in a stack, the last one in front, and what is seen does not", async () => {
  await until(async () => String(await waiting()) === "place-15,place-18,place-22", "the three that are below");
  await has(`${FRONT} .stack-more`, "2 more");
  await has(`${FRONT} .calls`);
  const [list, front] = [await boxOf("#left .list"), await boxOf(FRONT)];
  expect(list.bottom - front.bottom).toBeCloseTo(8, 0);
});

test("as the list scrolls each card lands on its row, and the background is only of the scroll", async () => {
  await value(`globalThis.seen = []; (function look() {
    const card = [...document.querySelectorAll(".stack .row")].find((one) => one.row.name === "#place-18");
    seen.push([card.getBoundingClientRect().top, card.at, Number(card.style.getPropertyValue("--skin"))]);
    if (card.checkVisibility({ visibilityProperty: true })) requestAnimationFrame(look); else globalThis.landed = card.getBoundingClientRect().top - [...document.querySelectorAll(".parts .row")].find((one) => one.row.name === "#place-18").getBoundingClientRect().top;
  })()`);
  await scrollTo(700); // at once, as a fast finger
  await until(() => value("globalThis.landed !== undefined"), "it is on its row");
  expect(Math.abs(await value("landed"))).toBeLessThan(0.1);
  const way = (await value("seen")).filter(([, at]) => at > 0 && at < 1);
  expect(way.length).toBeGreaterThan(3); // it was seen on its way
  expect(way.every(([, , skin]) => skin === 0)).toBe(true);
  await scrollTo(9999);
  await until(async () => !(await waiting()).length, "all are on their rows");
  expect(await value('[...document.querySelectorAll(".parts .row")].every((one) => !one.style.opacity)')).toBe(true);
  await scrollTo(0);
  await until(async () => (await waiting()).length === 3, "they are back");
});

test("a tap opens the fan in the order of the list, and a tap outside, a scroll or Escape closes it", async () => {
  await opensFan();
  await still();
  await until(async () => (await boxOf(".stack .row:nth-child(3)")).bottom < (await boxOf(FRONT)).top, "they are one over the other");
  expect(await waiting()).toEqual(["place-15", "place-18", "place-22"]);
  await tapAt(100, 200); // on a row that is under it
  await until(async () => !await isOpen(), "a tap closed it");
  await opensFan();
  await scrollTo(10);
  await until(async () => !await isOpen(), "the scroll closed it");
  await opensFan();
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await until(async () => !await isOpen(), "Escape closed it");
  expect(await value('document.querySelector("#left").checkVisibility()')).toBe(true);
});

test("a card of the fan goes to its place, and with only one left a tap goes straight to it", async () => {
  await opensFan();
  await until(async () => (await boxOf(".stack .row:nth-child(3)")).bottom < (await boxOf(FRONT)).top, "they are one over the other");
  await tap(".stack .row:nth-child(3)");
  await opens("#place-18");
  await openSide();
  await until(async () => String(await waiting()) === "place-15,place-22", "the one that was read is not there");
  await opensFan();
  await until(async () => (await boxOf(".stack .row:nth-child(2)")).bottom < (await boxOf(FRONT)).top, "they are one over the other");
  await tap(".stack .row:nth-child(2)");
  await opens("#place-15");
  await openSide();
  await until(async () => String(await waiting()) === "place-22", "only one is left");
  await gone(".stack-more");
  await tap(FRONT);
  await opens("#place-22");
  send("place-15", "place-18");
  await openSide();
  await until(async () => (await waiting()).length === 2, "two wait again");
  await opensFan();
  const { right, top, bottom } = await boxOf(FRONT);
  await tapAt(right - 40, (top + bottom) / 2); // where it said how many more there are
  await opens("#place-18");
});

test("who asks for less motion has the cards in the stack or on their rows, and nothing between", async () => {
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  send("place-15", "place-22");
  await openSide();
  await until(async () => (await waiting()).length === 2, "two wait");
  for (const top of [60, 150, 220, 300, 420]) {
    await scrollTo(top);
    await still();
    expect((await value('[...document.querySelectorAll(".stack .row")].map(({ at }) => at)')).every((at) => at === 0 || at === 1)).toBe(true);
  }
});

test("nothing failed in the page, or was stopped by its security policy", () => expect(errors).toEqual([]));
