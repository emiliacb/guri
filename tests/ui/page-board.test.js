/** The board in the browser, with the mouse and with the keyboard. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { FASTER, createBrowser } from "../browser.js";
import { addPlugin, addChats, createGateway, showsSince, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, mouse, open, opens, press, settled, still, value, write } = createBrowser(guri);
const at = Date.now();
const columnOf = globalThis.columnsForTests = { 1: 0, 2: 1 }; // where each card is, for the plugin
globalThis.chosenForTests = { agents: [], active: "any", needs: false, sort: "last", hand: [] };
const isIn = (card, column, name) => until(async () => columnOf[card] === column && await value(`document.querySelectorAll(".board section")[${column}].textContent.includes("${name}") && !document.querySelector(".carried")`), () => `${name} in the column ${column}, and not in ${columnOf[card]}`);
/** Where to take a card, once it does not move, and where to leave it in the column of that number. */
const placeOf = (name) => still().then(() => value(`(({ x, y }) => ({ x: x + 60, y: y + 15 }))([...document.querySelectorAll(".goal-card")].find((one) => one.textContent.includes("${name}")).getBoundingClientRect())`));
const placeIn = (column) => value(`(({ x }) => ({ x: x + 60, y: 400 }))(document.querySelectorAll(".board section")[${column}].getBoundingClientRect())`);

beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  const opens = (channel) => `actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: "${channel}" } }]`;
  addPlugin(guri.dir, "board", `const cards = [{ id: 1, title: "prices", text: "the page of the prices", note: "Which one do people see first?", agent: "helper", mark: true, ${opens("sales")} }, { id: 2, title: "header", text: "the logo and three links", agent: "guri", live: true, since: ${at - 65_000}, ${opens("terminal")} }];
    export const read = () => ({ kind: "board", title: "Board", filters: { chosen: globalThis.chosenForTests, path: "PUT /chosen" }, columns: ["Needs attention", "Working now", "Waiting", "Archived"].map((title, i) => ({ title, drop: { path: "POST /moves", input: { column: i }, as: "card" }, cards: cards.filter(({ id }) => globalThis.columnsForTests[id] === i) })) });
    export const move = ({ card, column }) => { if (column === 3) throw new Error("not there"); globalThis.columnsForTests[card] = column; return {}; };
    export const choose = (change) => { Object.assign(globalThis.chosenForTests, change); return {}; };`, { "PUT /chosen": { function: "choose", by: "member", params: ["agents?", "active?", "needs?", "sort?", "hand?"], help: "keeps what is chosen" }, "POST /moves": { function: "move", by: "member", params: ["card", "column"], help: "moves one" }, "GET /board": { function: "read", by: "member", help: "the work", view: "Board", kind: "board", icon: "board", place: "center", order: 0 } });
  addChats(guri, { "guri/emilia/header": { agent: "guri", by: "emilia", from: null, state: "working", step: "Thinking", since: Date.now(), waits: [], result: "" } });
  guri.channelId("guri/emilia/header");
  await open();
  await login();
  await write("#sales");
  await opens("#sales");
}, 30_000);
afterAll(close);

test("the board has a column for each state, and the right sidebar stays", async () => {
  await has("#right", "header");
  await click(".view-link", "Board");
  await has(".board section", "Which one do people see first?");
  await showsSince(at - 65_000, () => value('document.querySelector(".goal-card .since")?.textContent'));
  expect(await value('[...document.querySelectorAll(".board h2")].map((one) => one.textContent)')).toEqual(["Needs attention1", "Working now1", "Waiting", "Archived"]);
  expect(await value("location.hash")).toBe("#/board");
  await has("#right", "header");
});

test("the right sidebar that the person hid stays hidden in the board", async () => {
  await click("#header [aria-label='Hide the right sidebar']");
  await gone("#right");
  await click("#left .row .open", "sales");
  await click(".view-link", "Board");
  await has(".board section", "Which one do people see first?");
  await gone("#right");
  await gone("#header .agent");
  await click("#header [aria-label='Show the right sidebar']");
  await has("#right", "header");
});

test("the agents at the right leave the work of one there, and not in the board", async () => {
  await click("#right .agent[aria-label='The work of helper']");
  await gone("#right", "header");
  await has(".goal-card", "header");
  await click("#right .agent", "All");
  await has("#right", "header");
});

test("with less motion the filters only come and go", async () => {
  const moves = () => value('document.querySelector(".column:has(#filters)").getAnimations().flatMap((one) => one.effect.getKeyframes()).map(({ transform, opacity }) => [transform, opacity].join(" ")).join()');
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await cdp("Animation.setPlaybackRate", { playbackRate: 0 }); // or it can be over before it is looked at
  await value('document.querySelector(".filter-button").click()');
  await until(async () => await moves() === "none 0,none 1", "it comes");
  await cdp("Animation.setPlaybackRate", { playbackRate: FASTER });
  await value('document.querySelector(".filter-button").click()');
  await gone("#filters");
  await cdp("Emulation.setEmulatedMedia", { features: [] });
});

test("the filters open beside the columns, say how many are on, and are the ones of the person", async () => {
  await click(".filter-button", "Filters");
  await click("#filters .choice", "helper");
  await gone(".goal-card", "header");
  await has(".filter-bar .seen", "1 of 2");
  await click("#filters .choice", "Between two dates");
  await has(".date:not(.out)", "10");
  await value('[...document.querySelectorAll(".date:not(.out)")].find((one) => one.textContent === "10").focus()');
  await click(".date:not(.out)", "10");
  await has(".note-center", "No chat fits these filters.");
  expect(await value('document.activeElement.matches(".date.limit") && document.activeElement.textContent')).toBe("10");
  await until(async () => Bun.deepEquals(globalThis.chosenForTests.agents, ["helper"]) && typeof globalThis.chosenForTests.active === "object", "they are kept");
  await click(".note-center .button", "Clear");
  await has(".goal-card", "header");
  await gone(".filter-bar .badge");
  await click(".filter-button", "Filters");
  await gone("#filters");
});

test("a card is ordered by hand inside its column", async () => {
  columnOf[2] = 0;
  guri.onRefresh("GET /board");
  await has(".board section:nth-child(1)", "header");
  const order = () => value('[...document.querySelectorAll(".board section:nth-child(1) .goal-card b")].map((one) => one.textContent).join()');
  expect(await order()).toBe("prices,header");
  const [from, to] = [await placeOf("header"), await placeOf("prices")];
  expect([from.x, from.y > to.y]).toEqual([to.x, true]); // one is under the other
  await mouse("mousePressed", from);
  await mouse("mouseMoved", { ...from, y: from.y - 20 });
  await mouse("mouseMoved", { ...to, y: to.y - 5 });
  await has(".goal-card.line-over", "prices");
  await mouse("mouseReleased", { ...to, y: to.y - 5 });
  await until(async () => await order() === "header,prices", "the other order");
  await until(() => globalThis.chosenForTests.sort === "hand", "it is kept");
  Object.assign(globalThis.chosenForTests, { sort: "last" });
  columnOf[2] = 1;
  guri.onRefresh("GET /board");
  await has(".board section:nth-child(2)", "header");
});

test("a card that an event moves while it is dragged is still the same one", async () => {
  Object.assign(globalThis.chosenForTests, { sort: "hand", hand: [2, 1] });
  guri.onRefresh("GET /board");
  const from = await placeOf("header");
  await mouse("mousePressed", from);
  await mouse("mouseMoved", { ...from, y: from.y - 20 });
  const time = () => value('document.querySelector(".cards .since").textContent');
  const before = await time();
  await until(async () => await time() !== before, "its time goes on");
  expect(errors).toEqual([]);
  columnOf[2] = 0;
  guri.onRefresh("GET /board");
  await has(".board section:nth-child(1)", "header");
  const over = await placeOf("prices"); // where the card already is, right before this one
  await mouse("mouseMoved", over);
  await gone(".line-over");
  await mouse("mouseReleased", over);
  await gone(".carried");
  expect(await value('[...document.querySelectorAll(".board section:nth-child(1) .goal-card b")].map((one) => one.textContent).join()')).toBe("header,prices");
  expect(await value('document.querySelectorAll(".taken, .line-under").length')).toBe(0);
  expect(globalThis.chosenForTests.hand).toEqual([2, 1]);
  Object.assign(globalThis.chosenForTests, { sort: "last" });
  columnOf[2] = 1;
  guri.onRefresh("GET /board");
  await has(".board section:nth-child(2)", "header");
});

test("a card goes to another column from where it was, and only that one", async () => {
  await value(`(() => {
    globalThis.moved = [];
    const { animate } = Element.prototype;
    Element.prototype.animate = function (...given) { moved.push([this.stop, new DOMMatrix(given[0][0].transform).e < -100]); return animate.apply(this, given); };
  })()`);
  await Bun.sleep(1000); // or it would be what the board had when it opened
  guri.dispatch({ channel: guri.channelId("sales"), author: "ana", content: { text: "hello" } });
  await has("#left .row.unseen", "sales");
  expect(await value("moved")).toEqual([]);
  columnOf[2] = 2;
  guri.onRefresh("GET /board");
  await has(".board section:nth-child(3)", "header");
  expect(await value("moved")).toEqual([[2, true]]);
  columnOf[2] = 1;
  guri.onRefresh("GET /board");
  await has(".board section:nth-child(2)", "header");
});

test("nothing moves when the page is loaded, nor in a board that changed while it was not seen", async () => {
  await cdp("Page.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: "globalThis.moved = []; const { animate } = Element.prototype; Element.prototype.animate = function (...given) { moved.push(this.textContent); return animate.apply(this, given); };" });
  await cdp("Page.reload");
  await has(".board section:nth-child(2)", "header");
  await click("#left .row .open", "sales");
  await gone(".board"); // the right sidebar is also over the board, so it does not say that the conversation is there
  await has("#right .job", "header");
  await value("globalThis.isOld = true");
  await cdp("Page.reload");
  await until(() => value("!globalThis.isOld"), "the page loads again");
  await has("#right .job", "header");
  columnOf[2] = 2;
  await click(".view-link", "Board");
  await has(".board section:nth-child(3)", "header");
  await click("#left .row .open", "sales");
  await gone(".board");
  columnOf[2] = 1;
  guri.onRefresh("GET /board");
  await settled(); // what arrives once the board is open does move
  await click(".view-link", "Board");
  await has(".board section:nth-child(2)", "header");
  await settled();
  expect(await value("moved")).toEqual([]);
});

test("a card is dragged to another column, also an empty one, and that does not open it", async () => {
  const [from, to] = [await placeOf("prices"), await placeIn(2)];
  await mouse("mousePressed", from);
  for (const part of [0.1, 0.5, 1]) await mouse("mouseMoved", { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part });
  await has(".board section.aimed", "Waiting");
  await mouse("mouseReleased", to);
  await isIn(1, 2, "prices");
  expect(await value("location.hash")).toBe("#/board");

  await mouse("mousePressed", await placeOf("prices"));
  await mouse("mouseMoved", to);
  await mouse("mouseMoved", await placeIn(1));
  await has(".carried");
  await press("Escape");
  await mouse("mouseReleased", await placeIn(1));
  await gone(".carried");
  await isIn(1, 2, "prices");
  expect(await value("location.hash")).toBe("#/board");

  await mouse("mousePressed", await placeOf("prices"));
  await mouse("mouseMoved", await placeIn(1));
  await mouse("mouseMoved", await placeIn(3));
  await mouse("mouseReleased", await placeIn(3));
  await has("#notice, .toasts", "not there");
  await isIn(1, 2, "prices"); // it goes back
});

test("a finger that holds a card takes it, and one that does not moves the board", async () => {
  const touch = (type, ...touchPoints) => cdp("Input.dispatchTouchEvent", { type, touchPoints });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  const [from, to] = [await placeOf("prices"), await placeIn(0)];
  await touch("touchStart", from);
  await touch("touchMove", { x: from.x - 30, y: from.y });
  await Bun.sleep(350);
  expect(await value('Boolean(document.querySelector(".carried"))')).toBe(false);
  await touch("touchEnd");
  await still();
  await touch("touchStart", from);
  await has(".carried", "prices");
  for (const part of [0.5, 1]) await touch("touchMove", { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part });
  await touch("touchEnd");
  await isIn(1, 0, "prices");
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
});

test("the master key takes the card that is chosen, and the arrows move it", async () => {
  await press("m", "m");
  await gone(".goal-card.chosen");
  await gone(".held");
  await press("ArrowDown");
  await has(".goal-card.chosen", "prices");
  await press("m", "m");
  await press("ArrowRight");
  await press("ArrowRight");
  await has(".board section:nth-child(3) .held", "prices");
  await press("Escape");
  await has(".board section:nth-child(1)", "prices");
  for (const [key, text] of [["m", "m"], ["ArrowRight"], ["ArrowRight"], ["Enter", "\r"]]) await press(key, text);
  await isIn(1, 2, "prices");
  for (const [key, text] of [["m", "m"], ["ArrowLeft"], ["ArrowLeft"], ["Enter", "\r"]]) await press(key, text);
  await isIn(1, 0, "prices");
});

test("the arrows go from one card to another and Enter opens it, and so does a click", async () => {
  await press("ArrowRight");
  await has(".goal-card.chosen", "header");
  await press("ArrowLeft");
  await has(".goal-card.chosen", "prices");
  await press("ArrowUp");
  await has(".filter-button.chosen");
  await press("ArrowDown");
  await has(".goal-card.chosen", "prices");
  await press("ArrowRight");
  await press("Enter");
  await opens("#terminal");
  await gone(".board");
  await click(".view-link", "Board");
  await click(".goal-card", "prices");
  await opens("#sales");
  await click(".view-link", "Board");
  await has(".goal-card", "prices");
  await value("globalThis.isOld = true");
  await cdp("Page.reload");
  await until(() => value('!globalThis.isOld && Boolean(document.querySelector(".goal-card"))'), "the board again");
  await press("Escape");
  await opens("#sales");
  await has("#right", "header");
  await until(() => value('location.hash === "#/channels/sales"'), "its address");
  expect(errors).toEqual([]);
});

test("the columns become narrower to fit, and under their minimum the next one is cut at the edge and the keys go to it", async () => {
  Object.assign(columnOf, { 1: 0, 2: 3 });
  await click(".view-link", "Board");
  guri.onRefresh("GET /board");
  await has(".board section:nth-child(4)", "header");
  await click(".filter-button", "Filters");
  await has("#filters", "helper");
  const seen = (width) => cdp("Emulation.setDeviceMetricsOverride", { width, height: 760, deviceScaleFactor: 1, mobile: false }).then(still);
  /** How much of each column is inside of the board: 1 is all of it. */
  const inside = () => value('(({ left, right }) => [...document.querySelectorAll(".board section")].map((one) => one.getBoundingClientRect()).map((one) => Math.round(100 * Math.max(0, Math.min(right, one.right) - Math.max(left, one.left)) / one.width) / 100))(document.querySelector("#center").getBoundingClientRect())');
  for (const width of [1440, 1728]) {
    await seen(width);
    expect(await inside()).toEqual([1, 1, 1, 1]);
  }
  await seen(1280);
  const [first, second, third, last] = await inside();
  expect([first, second, last]).toEqual([1, 1, 0]);
  expect(third).toBeWithin(0.3, 0.7);
  expect(await value("document.documentElement.scrollWidth")).toBe(1280);
  await press("ArrowDown");
  await press("ArrowRight");
  await has(".goal-card.chosen", "header");
  await until(async () => (await inside())[3] === 1, "the last column comes into view");
  await cdp("Emulation.clearDeviceMetricsOverride");
  expect(errors).toEqual([]);
});
