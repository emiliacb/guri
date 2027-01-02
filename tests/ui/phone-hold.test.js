/** A finger in the sidebars of a phone. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addChats, createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, close, errors, gone, has, login, open, still, value } = createBrowser(guri, ["--disable-frame-rate-limit", "--disable-gpu-vsync"]); // each touch waits for a frame
const chats = {};
const one = (selector, text = "") => `[...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.checkVisibility() && one.textContent.includes(${JSON.stringify(text)}))`;
const boxOf = (selector, text) => value(`(({ left, top, right, width, height }) => ({ left, top, right, width, height }))(${one(selector, text)}.getBoundingClientRect())`);
const touch = (type, at) => cdp("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
const middle = async (selector, text) => {
  await has(selector, text);
  await still();
  const { left, top, width, height } = await boxOf(selector, text);
  return { x: left + width / 2, y: top + height / 2 };
};

async function hold(selector, text) {
  await touch("touchStart", await middle(selector, text));
  await Bun.sleep(700);
  await touch("touchEnd");
}
async function tap(selector, text) {
  await touch("touchStart", await middle(selector, text));
  await touch("touchEnd");
}
async function drawer(side) {
  await tap(`#header [aria-label="Show the ${side} sidebar"]`);
  await has(`#${side}`);
  await until(async () => (await boxOf(`#${side}`))[side] === (side === "left" ? 0 : 390), "the drawer is in its place");
}
const escape = async () => {
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await gone(".sheet .deeds");
};

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  addChats(guri, chats);
  await open();
  await login();
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });
  await gone("#left");
}, 30_000);
afterAll(close);

test("the button of a row and of a title is not seen, and it is there for the keys and who listens", async () => {
  await drawer("left");
  await has("#left .row.channel", "sales");
  const all = await value('[...document.querySelectorAll(\'#left [aria-label="What to do with it"]\')].map((one) => [one.offsetWidth, getComputedStyle(one).opacity, getComputedStyle(one).visibility])');
  expect(all.length).toBeGreaterThan(1);
  expect(new Set(all.map(String))).toEqual(new Set(["1,0,visible"]));
});

test("a row and a title that are held have their menu, and lifting the finger leaves it", async () => {
  for (const [selector, text] of [["#left .row.channel .open", "sales"], ["#left .part-top", "Channels"]]) {
    await hold(selector, text);
    await has(".sheet .deeds");
    await Bun.sleep(200);
    await has(".sheet .deeds");
    await escape();
  }
});

test("an option with several ways opens them in the same sheet, and the one that is chosen closes it", async () => {
  await hold("#left .row.channel .open", "sales");
  await tap(".sheet .item", "Notify me of");
  await has(".sheet h2", "Notify me of");
  await has('.sheet [aria-pressed="true"]', "As usual");
  await tap(".sheet .item", "All messages");
  await gone(".sheet .deeds");
  await until(() => guri.attention.levelOf("emilia", "sales") === "all", "it is saved");
});

test("a row that is held and moved is carried, and one that is moved at once is not", async () => {
  const at = await middle("#left .row.channel .open", "sales");
  await touch("touchStart", at);
  await Bun.sleep(330);
  await touch("touchMove", { x: at.x, y: at.y + 30 });
  await has(".row-fly");
  await touch("touchEnd");
  await gone(".row-fly");
  await touch("touchStart", at);
  await touch("touchMove", { x: at.x, y: at.y - 40 });
  await Bun.sleep(600);
  expect(await value('Boolean(document.querySelector(".row-fly, .sheet[data-open]"))')).toBe(false);
  await touch("touchEnd");
});

test("every row and title that has the button has the menu without it", async () => {
  const all = `document.querySelectorAll('#left [aria-label="What to do with it"]')`;
  const count = await value(`${all}.length`);
  for (let i = 0; i < count; i++) {
    expect(await value(`${all}[${i}].closest(".row, .part-top").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`)).toBe(false);
    await escape();
  }
});

test("the titles of the sections are read by who holds the phone", async () => {
  expect(new Set(await value('[...document.querySelectorAll("#left .part-tab, #left .status")].map((one) => getComputedStyle(one).fontSize)'))).toEqual(new Set(["15px"]));
});

test("the faces stay below the jobs, which scroll, and reach the edges of the drawer, and their button is pressed there", async () => {
  for (let i = 0; i < 20; i++) {
    const path = `guri/emilia/job-${i}`;
    chats[path] = { agent: "guri", by: "guri", from: null, state: i ? "working" : "done", step: "", since: Date.now(), result: "", needs: null };
    guri.editChannel(guri.channelId(path), { goal: "the page has the prices" });
  }
  guri.onChange();
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await gone("#left");
  await drawer("right");
  await has("#right .job", "job-19");
  await has('#right [aria-expanded="false"]', "Done");
  await gone("#right .job", "job-0");
  await still();
  const [nav, whose, more, list] = [await boxOf("#right"), await boxOf("#right .whose"), await boxOf('#right .whose [aria-label="What to do with it"]'), await boxOf("#right .list")];
  expect([whose.left, whose.right, more.right, whose.top + whose.height]).toEqual([nav.left, nav.right, nav.right, nav.top + nav.height]);
  expect(list.top + list.height).toBe(whose.top);
  expect((await boxOf("#right .agent")).left).toBe(nav.left + 10);
  expect(await value('(document.querySelector("#right .list").scrollTop = 9999, document.querySelector("#right .list").scrollTop)')).toBeGreaterThan(100);
  expect(await boxOf("#right .whose")).toEqual(whose);
  await tap('#right .whose [aria-label="What to do with it"]');
  await has(".sheet .deeds");
  await escape();
  expect(errors).toEqual([]);
});
