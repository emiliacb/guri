/** The parts of the sidebars in the page: the mouse, a finger and the keys take them to another place, and every screen of the person shows the same. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, mouse, ofPart, open, press, still, value } = createBrowser(guri);
const FIRST = "Board,Wiki,Routines,Files,Favorites,Channels,Direct messages | Activity";
const size = (width, height, mobile = false) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });

/** The parts of the left and of the right, with a + between the ones that are together. */
const parts = () => value(`["left", "right"].map((side) => [...document.querySelectorAll("#" + side + " .part-of")].sort((a, b) => a.offsetTop - b.offsetTop).map((part) => [...part.querySelectorAll(".part-tab:not(.leaves)")].map((tab) => tab.ariaLabel).join("+") || part.querySelector(".view-link .name").textContent).join()).join(" | ")`);
const shows = (wanted) => {
  let seen;
  return until(async () => (seen = await parts()) === wanted, () => `${wanted}, and not ${seen}`);
};
/** What the gateway has of the person, by the title of each part. */
const kept = () => guri.config.sidebars?.emilia?.places;
async function reset() {
  await press("Escape");
  guri.config.sidebars = {};
  guri.editChannel(guri.channelId("place-7"), { favorite: true }, "emilia");
  await guri.call("PUT /sidebars", {}, { person: "emilia" });
  await shows(FIRST);
  await still();
}
const headOf = (title) => value(`(({ x, y, height }) => ({ x: x + 24, y: y + height / 2 }))([...document.querySelectorAll(".part-top")].find((one) => one.checkVisibility() && one.textContent.includes("${title}")).getBoundingClientRect())`);
const frames = (count = 2) => value(`new Promise((done) => { let left = ${count}; (function next() { left-- ? requestAnimationFrame(next) : done(0); })(); })`);

/** Moves by steps, one in each frame, as a hand does. */
async function go(from, to, { steps = 12, move = (at) => mouse("mouseMoved", at), rests = () => frames(1) } = {}) {
  for (let i = 1; i <= steps; i++) {
    await move({ x: from.x + (to.x - from.x) * i / steps, y: from.y + (to.y - from.y) * i / steps });
    await rests();
  }
}
async function take(title) {
  await still();
  const at = await headOf(title);
  await mouse("mouseMoved", at, "none");
  await mouse("mousePressed", at);
  return at;
}

setDefaultTimeout(20_000);
beforeAll(async () => {
  for (const name of ["sales", ...Array.from({ length: 8 }, (_, i) => `place-${i}`)]) guri.create(name, "emilia");
  await open();
  await size(1300, 900);
  await login();
  guri.editChannel(guri.channelId("place-7"), { favorite: true }, "emilia");
  await shows(FIRST);
}, 30_000);
afterAll(close);

test("a part goes where the mouse leaves it, a click still folds it, and Undo puts it back", async () => {
  const from = await take("Favorites");
  const to = { x: from.x, y: (await headOf("Channels")).y + 250 };
  await go(from, to);
  await Bun.sleep(150);
  await mouse("mouseReleased", to);
  await shows("Board,Wiki,Routines,Files,Channels,Favorites,Direct messages | Activity");
  await until(() => kept()?.left.flat().join() === "GET /board,GET /wiki,GET /routines,GET /files,channels,favorites,direct", () => JSON.stringify(kept()));
  await still();
  expect(await value('document.querySelectorAll(".fly").length + document.documentElement.className')).toBe("0");
  await click(".did button", "Undo");
  await shows(FIRST);
  await click(".part-top", "Channels");
  await gone("#left .channel", "sales");
  await click(".part-top", "Channels");
  await has("#left .channel", "sales");
});

test("the avatars of a part without a title have the button of its menu", async () => {
  await reset();
  await click("#right .whose [aria-label='What to do with it']");
  await has(".menu .item", "To the left sidebar");
  await press("Escape");
});

test("Escape gives back the one that is in the hand", async () => {
  await reset();
  const from = await take("Channels");
  await go(from, { x: 700, y: 300 });
  await has(".fly", "Channels");
  await press("Escape");
  await mouse("mouseReleased", { x: 700, y: 300 });
  await still();
  await gone(".fly");
  await shows(FIRST);
  expect(kept()).toBeUndefined();
});

test("one that is thrown over the conversation goes back, and not to the other sidebar", async () => {
  await reset();
  const from = await take("Direct messages");
  await go(from, { x: 820, y: 300 }, { steps: 10 });
  await mouse("mouseReleased", { x: 820, y: 300 });
  await still();
  await gone(".fly");
  await shows(FIRST);
});

test("a link goes above or below another one by the half that is nearer, never as its tab, and can always go back", async () => {
  await reset();
  const row = (await headOf("Routines")).y - (await headOf("Wiki")).y;
  /** Takes Wiki to a part of a row over or under the middle of another title, where it stays for a moment, and says what is seen before it is let go. */
  const leave = async (title, by) => {
    const from = await take("Wiki");
    const over = await headOf(title);
    const to = { x: over.x, y: over.y + by * row };
    await go(from, to);
    await go(to, { ...to, x: to.x + 2 }, { steps: 15 });
    const seen = await parts();
    await mouse("mouseReleased", to);
    await shows(seen); // it stays where it was seen
    await still();
    return seen.split(",Favorites")[0];
  };
  for (const [title, by, wanted] of [
    ["Files", 0.3, "Board,Routines,Files,Wiki"], ["Files", -0.3, "Board,Routines,Wiki,Files"], ["Routines", -0.3, "Board,Wiki,Routines,Files"],
    ["Board", -0.3, "Wiki,Board,Routines,Files"], ["Board", 0.3, "Board,Wiki,Routines,Files"],
  ]) expect([title, by, await leave(title, by)]).toEqual([title, by, wanted]);
});

test("in the hand it already is what it will be there: a link among the links, and a list with its pages among the lists", async () => {
  await reset();
  const { join: channel } = await guri.call("POST /wiki/pages", { name: "trip" }, { person: "emilia" });
  const rows = () => value('document.querySelectorAll(".fly-card .part-rows > *").length');
  const from = await take("Wiki");
  const [board, direct] = [await headOf("Board"), await headOf("Direct messages")];
  await go(from, { ...direct, y: direct.y - 14 }, { steps: 24 });
  await until(async () => await rows() > 0, "it has its pages");
  await go({ ...direct, y: direct.y - 14 }, { ...board, y: board.y + 14 }, { steps: 24 });
  await until(async () => await rows() === 0, "it is a link");
  await mouse("mouseReleased", { ...board, y: board.y + 14 });
  await shows(FIRST);
  await guri.call("DELETE /wiki/pages", { channel }, { person: "emilia" });
});

test("between the last link and the first list it is one or the other by the nearer, and nothing else changes", async () => {
  await reset();
  const links = () => value('[...document.querySelectorAll("#left .view-link .name")].map((one) => one.textContent).sort().join()');
  for (const [by, is] of [[48, "Board,Files,Routines"], [18, "Board,Files,Routines,Wiki"]]) {
    const from = await take("Wiki");
    const files = await headOf("Files");
    const to = { x: from.x, y: files.y + by };
    await go(from, to);
    await mouse("mouseReleased", to);
    await shows("Board,Routines,Files,Wiki,Favorites,Channels,Direct messages | Activity");
    await still();
    expect(await links()).toBe(is);
  }
});

const divider = () => value('(({ style, classList }, list) => ({ isSeen: classList.contains("seen"), y: list.getBoundingClientRect().y + new DOMMatrix(style.transform).m42 }))(document.querySelector(".parts-divider"), document.querySelector("#left .parts"))');
/** Takes a part near the divider, and then to its other side, as far from it as `by` says. */
async function cross(title, by) {
  expect((await divider()).isSeen).toBe(false);
  const from = await take(title);
  const near = { x: from.x, y: (await divider()).y - 40 * Math.sign(by) };
  await go(from, near);
  await frames(40);
  const { isSeen, y } = await divider();
  expect(isSeen).toBe(true);
  const to = { x: from.x, y: y + 16 * -Math.sign(by) + by };
  await go(near, to);
  await mouse("mouseReleased", to);
  await still();
  await until(async () => !(await divider()).isSeen, "the divider went away");
}
const linksOf = () => kept()?.links.join();

test("a divider is between the links and the lists while a part is carried, and what goes over it changes", async () => {
  await reset();
  await cross("Files", 8);
  await until(() => linksOf() === "GET /board,GET /wiki,GET /routines", linksOf);
  await cross("Files", -8);
  await until(() => linksOf() === "GET /board,GET /wiki,GET /routines,GET /files", linksOf);
});

test("the divider is there also without links, and without lists", async () => {
  await reset();
  for (const one of ["board", "wiki", "routines", "files"]) await guri.call("PATCH /sidebars", { part: `GET /${one}`, side: "hidden" }, { person: "emilia" });
  await shows("Favorites,Channels,Direct messages | Activity");
  await cross("Channels", -8);
  await until(() => linksOf() === "channels", linksOf);
  await cross("Channels", 8);
  await until(() => linksOf() === "", linksOf);
  for (const part of ["favorites", "direct"]) await guri.call("PATCH /sidebars", { part, side: "hidden" }, { person: "emilia" });
  await guri.call("PATCH /sidebars", { part: "GET /files", side: "left", before: "channels", link: true }, { person: "emilia" });
  await guri.call("PATCH /sidebars", { part: "channels", side: "left", before: null, link: true }, { person: "emilia" });
  await until(() => linksOf() === "GET /files,channels", linksOf);
  await still();
  await cross("Channels", 8);
  await until(() => linksOf() === "GET /files", linksOf);
});

test("an empty Favorites does not come while a list is in the hand, and does not take its place", async () => {
  await reset();
  guri.editChannel(guri.channelId("place-7"), { favorite: false }, "emilia");
  await shows("Board,Wiki,Routines,Files,Channels,Direct messages | Activity");
  const from = await take("Direct messages");
  const to = { x: from.x, y: (await headOf("Channels")).y - 14 };
  await go(from, to);
  expect(await parts()).toBe("Board,Wiki,Routines,Files,Direct messages,Channels | Activity");
  await mouse("mouseReleased", to);
  await still();
  await shows("Board,Wiki,Routines,Files,Direct messages,Channels | Activity");
});

test("Channels among the links opens in the column, with nothing unfolded in its place, and what is chosen beside it", async () => {
  await size(1440, 900); // with room for the column
  await reset();
  await guri.call("PATCH /sidebars", { part: "channels", side: "left", before: "GET /wiki" }, { person: "emilia" });
  await has(".view-link", "Channels");
  await still();
  await gone("#left .channel", "sales");
  await click(".view-link .name", "Channels");
  await has(".view-link.current", "Channels");
  await click(".column .channel .open", "sales");
  await has(".column .current", "sales");
  await gone("#left .channel", "sales");
  expect(await value('document.querySelector(".view-link:has([aria-label=Channels]) .turn:not([hidden])")')).toBeNull();
  await click(".listing-button");
  await gone(".column");
  await click(".listing-button");
  await has(".column .current", "sales");
  await size(1300, 900);
});

test("one that is thrown inside of its sidebar goes where it was seen", async () => {
  await reset();
  const from = await take("Board");
  const to = { x: from.x, y: (await headOf("Files")).y + 8 };
  await go(from, to, { steps: 4 });
  const seen = await parts();
  await mouse("mouseReleased", to);
  await shows(seen);
  expect(seen).toStartWith("Wiki,Routines,Files,Board");
});

test("to the right of the title of another one it goes together with it, as a tab", async () => {
  await reset();
  const from = await take("Direct messages");
  const title = await headOf("Channels");
  const to = { ...title, x: title.x + 60 };
  await go(from, to, { steps: 24 });
  await go(to, { ...to, x: to.x + 2 }, { steps: 20 }); // it stays there for a moment
  await mouse("mouseReleased", to);
  await shows("Board,Wiki,Routines,Files,Favorites,Channels+Direct messages | Activity");
  await still();
  await click(".part-tab[aria-label='Direct messages']");
  await has("#left .channel", "guri");
  await gone("#left .channel", "sales");
});

test("an open list goes as a tab of another one from above, and stays it under the same hand", async () => {
  await reset();
  await still();
  const from = await take("Channels");
  const title = await headOf("Direct messages");
  const to = { ...title, x: title.x + 60 };
  await go(from, to, { steps: 24 });
  await go(to, { ...to, x: to.x + 2 }, { steps: 30 });
  const seen = await parts();
  expect(seen).toContain("Direct messages+Channels");
  await mouse("mouseReleased", to);
  await shows(seen);
});

/** Favorites, closed, over Direct messages, and Channels, closed, at the end of the same sidebar. */
async function closed(side) {
  await reset();
  const { left, right } = { left: "Board,Wiki,Routines,Files", right: "Activity" };
  for (const part of ["favorites", "direct", "channels"]) await guri.call("PATCH /sidebars", { part, side, before: null, ...(part !== "direct" && { folded: true }) }, { person: "emilia" });
  const lists = "Favorites,Direct messages,Channels";
  await shows(side === "left" ? `${left},${lists} | ${right}` : `${left} | ${right},${lists}`);
  await still();
}
const lists = async () => (await parts()).split(/,| \| /).filter((one) => !/^(Board|Wiki|Routines|Files|Activity)$/.test(one)).join();

for (const side of ["left", "right"]) test(`a list goes between a closed one and the next one at the ${side}, and a hand that goes straight makes no tab`, async () => {
  await closed(side);
  const from = await take("Channels");
  const top = await headOf("Favorites");
  const seen = [];
  const at = { ...from };
  /** Slowly, as who looks for the place. */
  const goes = async (y) => {
    while (at.y !== y) {
      at.y += Math.sign(y - at.y) * Math.min(2, Math.abs(y - at.y));
      await mouse("mouseMoved", at);
      await frames(2);
      const now = await lists();
      if (seen.at(-1)?.now !== now) seen.push({ now, y: at.y });
    }
  };
  await goes(top.y - 10);
  await goes(from.y);
  expect(seen.map(({ now }) => now)).toEqual(["Favorites,Direct messages,Channels", "Favorites,Channels,Direct messages", "Channels,Favorites,Direct messages", "Favorites,Channels,Direct messages", "Favorites,Direct messages,Channels"]);
  const [, enters, leaves, comesBack, goesOut] = seen.map(({ y }) => y);
  expect(Math.min(enters - leaves, goesOut - comesBack)).toBeGreaterThan(40);
  await goes(enters - 6);
  await mouse("mouseReleased", at);
  await still();
  expect(await lists()).toBe("Favorites,Channels,Direct messages");
});

test("a second tab that goes straight over the title of another list is not its tab", async () => {
  await closed("left");
  await guri.call("PATCH /sidebars", { part: "channels", with: "direct" }, { person: "emilia" });
  await until(async () => await lists() === "Favorites,Direct messages+Channels", lists);
  await still();
  const from = await value(`(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(document.querySelector("#left .part-tab[aria-label='Channels']").getBoundingClientRect())`);
  const { y } = await headOf("Favorites");
  await mouse("mouseMoved", from, "none");
  await mouse("mousePressed", from);
  const seen = new Set();
  for (let at = from.y; at > y - 10; at -= 2) {
    await mouse("mouseMoved", { ...from, y: at });
    await frames(2);
    seen.add(await lists());
  }
  await mouse("mouseReleased", { ...from, y: y - 10 });
  expect([...seen]).toEqual(["Favorites,Direct messages+Channels", "Favorites,Channels,Direct messages", "Channels,Favorites,Direct messages"]);
});

test("it is a tab to the right of a title, and the same hand takes it from there to the place below", async () => {
  await closed("left");
  const from = await take("Channels");
  const title = await headOf("Favorites");
  const right = { x: title.x + 60, y: title.y };
  const now = async (to) => {
    await go(to, { ...to, x: to.x + 2 }, { steps: 20 });
    return lists();
  };
  await go(from, title, { steps: 30 });
  expect(await now(title)).toBe("Channels,Favorites,Direct messages");
  const lower = { x: right.x, y: (await value(`document.querySelector(".part-of:has([aria-label='Favorites'])").offsetTop - document.querySelector(".part-of:has([aria-label='Channels'])").offsetTop`)) + title.y }; // where the title is now
  await go(title, lower, { steps: 20 });
  expect(await now(lower)).toBe("Favorites+Channels,Direct messages");
  await go(lower, right, { steps: 20 });
  expect(await now(right)).toBe("Favorites+Channels,Direct messages");
  for (const x of [right.x - 10, right.x + 10]) expect(await now({ ...right, x })).toBe("Favorites+Channels,Direct messages");
  const below = { ...right, y: title.y + 23 }; // the middle of the two titles
  await go(right, below, { steps: 20 });
  expect(await now(below)).toBe("Favorites,Channels,Direct messages");
  await mouse("mouseReleased", below);
  await still();
  expect(await lists()).toBe("Favorites,Channels,Direct messages");
});

test("a sidebar without parts leaves its room, and comes out again when one is carried near it", async () => {
  await reset();
  await ofPart("Activity", "Hide");
  await gone("#right");
  expect(await value('document.querySelector("#conversation").getBoundingClientRect().right')).toBe(1292); // 8 of the frame
  await click('#header [aria-label^="The right sidebar is empty"]');
  await has(".menu .item", "Show Activity");
  await press("Escape");
  const from = await take("Channels");
  await go(from, { x: 1180, y: 300 }, { steps: 20 });
  await Bun.sleep(400);
  expect(await value('document.querySelector("#right").getBoundingClientRect().left')).toBeLessThan(1100);
  await mouse("mouseReleased", { x: 1180, y: 300 });
  await shows("Board,Wiki,Routines,Files,Favorites,Direct messages | Channels");
  await still();
  expect(await value('document.querySelector("#conversation").getBoundingClientRect().right')).toBeLessThan(1100);
});

test("its border says how much of a list is seen, never less than a few rows", async () => {
  await reset();
  await still();
  const at = await value(`(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(document.querySelector(".part-border[aria-label='Height of Channels']").getBoundingClientRect())`);
  await mouse("mouseMoved", at, "none");
  await mouse("mousePressed", at);
  await go(at, { ...at, y: at.y - 400 });
  await mouse("mouseReleased", { ...at, y: at.y - 400 });
  await until(() => kept()?.rows.channels === 2, () => JSON.stringify(kept()));
  await ofPart("Channels", "Fit its height");
  await until(() => !kept().rows.channels, () => JSON.stringify(kept()));
});

test("a border that is pulled lets go when another screen hides its part", async () => {
  await reset();
  await still();
  const at = await value(`(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(document.querySelector(".part-border[aria-label='Height of Channels']").getBoundingClientRect())`);
  await mouse("mouseMoved", at, "none");
  await mouse("mousePressed", at);
  await go(at, { ...at, y: at.y - 100 });
  await guri.call("PATCH /sidebars", { part: "channels", side: "hidden" }, { person: "emilia" });
  await until(async () => !(await parts()).includes("Channels"), "it is hidden");
  await until(() => value('!document.documentElement.classList.contains("parts-move")'), "nothing moves anymore");
  await mouse("mouseReleased", { ...at, y: at.y - 100 });
  expect(kept().rows).toEqual({});
});

test("the keys take a part with Space, and it goes with the arrows", async () => {
  await reset();
  await press("ArrowLeft");
  await until(async () => { await press("ArrowUp"); return value('document.querySelector("#left .chosen")?.ariaLabel === "Favorites"'); }, "Favorites is chosen");
  await press(" ", " ");
  await until(() => value('[...document.querySelectorAll("[role=status]")].some((one) => one.textContent.startsWith("Favorites is taken"))'), "what it says");
  await press("ArrowDown");
  await shows("Board,Wiki,Routines,Files,Channels+Favorites,Direct messages | Activity");
  await press("ArrowRight");
  await press("Enter", "\r");
  await until(() => kept()?.right.flat().includes("favorites"), () => JSON.stringify(kept()));
  await press("Escape");
});

test("another screen shows the same, and what it changes comes here", async () => {
  await reset();
  await guri.call("PATCH /sidebars", { part: "direct", side: "right" }, { person: "emilia" });
  await until(async () => (await parts()).endsWith("Direct messages"), "it came");
  await guri.call("PATCH /channels/:channel", { channel: "sales", favorite: true }, { person: "emilia" });
  await has(".part-of:has([aria-label='Favorites']) .channel", "sales");
});

test("with less motion nothing goes across the page", async () => {
  await reset();
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  const places = await value(`new Promise((done) => {
    const part = document.querySelector(".part-of:has([aria-label='Direct messages'])"), seen = new Set();
    document.querySelector("#left .part-top:has([aria-label='Channels']) .part-tab").click();
    (function look(left) { seen.add(part.getBoundingClientRect().top); if (left) requestAnimationFrame(() => look(left - 1)); else done([...seen]); })(20);
  })`);
  expect(places.length).toBe(2); // where it was and where it is
  await cdp("Emulation.setEmulatedMedia", { features: [] });
  await reset();
});

test("the first page opens before there is any, and a new one is asked for from anywhere", async () => {
  await size(1440, 900); // with room for the column
  await reset();
  await click(".part-top", "Wiki");
  await gone("#left .row.current");
  await ofPart("Wiki", "New page");
  await has(".column .small");
  await press("Escape");
  await gone(".column .small");
  await size(1300, 900);
});

test("a finger takes a part after a moment, and before it the list scrolls", async () => {
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await size(390, 760, true);
  await gone("#left");
  await click('#header [aria-label="Show the left sidebar"]');
  await until(() => value('Math.round(document.querySelector("#left").getBoundingClientRect().left) === 0'), "the drawer is in its place");
  await still();
  const touch = (type, at) => Promise.race([cdp("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] }), Bun.sleep(50)]); // while the list scrolls Chrome answers later
  const rests = () => Bun.sleep(20); // a page has no frames for who asks while Chrome waits for a touch
  const from = await headOf("Channels");
  await touch("touchStart", from);
  await go(from, { ...from, y: from.y - 60 }, { move: (at) => touch("touchMove", at), rests });
  await gone(".fly");
  await touch("touchEnd");
  await still();
  await value('document.querySelector("#left .list").scrollTop = 0');
  await Bun.sleep(1500); // a finger that stops the list takes nothing
  const at = await headOf("Favorites");
  await touch("touchStart", at);
  await Bun.sleep(320); // held, and before it would have its menu
  await touch("touchMove", { ...at, y: at.y + 12 }); // a phone carries it once it moves
  await has(".fly", "Favorites");
  for (const type of ["pointerup", "pointercancel"]) await value(`dispatchEvent(new PointerEvent("${type}", { pointerId: 99, pointerType: "touch", isPrimary: false }))`); // of another finger, which Chrome does not let a test lift alone
  expect(await value('document.documentElement.classList.contains("carries")')).toBe(true);
  const to = await headOf("Board");
  await go(at, { ...at, y: to.y - 20 }, { move: (one) => touch("touchMove", one), rests, steps: 20 });
  await touch("touchEnd");
  await until(() => kept()?.left[0].join() === "favorites", () => JSON.stringify(kept()));
  await still();
  const again = await headOf("Favorites");
  await touch("touchStart", again);
  await Bun.sleep(320);
  await go(again, { x: 360, y: 300 }, { move: (one) => touch("touchMove", one), rests, steps: 20 });
  await until(() => value('Math.round(document.querySelector("#right").getBoundingClientRect().right) === 390'), "the other drawer comes");
  expect(await value('document.elementsFromPoint(300, 300).length > 0 && document.querySelector(".fly").matches(":popover-open")')).toBe(true);
  await touch("touchEnd");
  await until(() => kept()?.right.flat().includes("favorites"), () => JSON.stringify(kept()));
});

test("nothing failed in the page", () => expect(errors).toEqual([]));
