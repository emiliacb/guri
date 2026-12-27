/** The board in the browser, with the mouse and with the keyboard. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addPlugin, addTasks, createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, mouse, open, opens, press, still, value, write } = createBrowser(guri);
const columnOf = globalThis.columnsForTests = { 1: 0, 2: 1 }; // where each card is, for the plugin
const isIn = (card, column, name) => until(async () => columnOf[card] === column && await value(`document.querySelectorAll(".board section")[${column}].textContent.includes("${name}") && !document.querySelector(".carried")`), () => `${name} in the column ${column}, and not in ${columnOf[card]}`);
/** Where to take a card, and where to leave it in the column of that number. */
const placeOf = (name) => value(`(({ x, y }) => ({ x: x + 60, y: y + 15 }))([...document.querySelectorAll(".task-card")].find((one) => one.textContent.includes("${name}")).getBoundingClientRect())`);
const placeIn = (column) => value(`(({ x }) => ({ x: x + 60, y: 400 }))(document.querySelectorAll(".board section")[${column}].getBoundingClientRect())`);

beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  const opens = (channel) => `actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: "${channel}" } }]`;
  addPlugin(guri.dir, "board", `const cards = [{ id: 1, title: "prices", text: "the page of the prices", note: "Which one do people see first?", agent: "helper", mark: true, ${opens("sales")} }, { id: 2, title: "header", text: "the logo and three links", agent: "guri", live: true, since: Date.now() - 65000, ${opens("terminal")} }];
    export const read = () => ({ kind: "board", title: "Board", columns: ["Needs attention", "Working now", "Waiting", "Archived"].map((title, i) => ({ title, drop: { path: "POST /moves", input: { column: i }, as: "card" }, cards: cards.filter(({ id }) => globalThis.columnsForTests[id] === i) })) });
    export const move = ({ card, column }) => { if (column === 3) throw new Error("not there"); globalThis.columnsForTests[card] = column; return {}; };`, { "POST /moves": { function: "move", by: "person", params: ["card", "column"], help: "moves one" }, "GET /board": { function: "read", by: "person", help: "the work", view: "Board", kind: "board", icon: "board", place: "center", order: 0 } });
  addTasks(guri, { "guri/emilia/header": { agent: "guri", by: "emilia", from: null, state: "working", step: "Thinking", since: Date.now(), waits: [], result: "" } });
  guri.channelId("guri/emilia/header");
  await open();
  await login();
  await write("#sales");
  await opens("#sales");
}, 30_000);
afterAll(close);

test("the board has a column for each state, and takes the place of the right sidebar", async () => {
  await has("#right", "header");
  await click(".view-link", "Board");
  await has(".board section", "Which one do people see first?");
  await has(".task-card .since", "1m 0");
  expect(await value('[...document.querySelectorAll(".board h2")].map((one) => one.textContent)')).toEqual(["Needs attention1", "Working now1", "Waiting", "Archived"]);
  expect(await value("location.hash")).toBe("#/board");
  await gone("#right");
});

test("the tabs of the header leave the work of one agent", async () => {
  await click("#header .agent[title='The work of guri']");
  await gone(".task-card", "prices");
  await click("#header .agent", "All");
  await has(".task-card", "prices");
});

test("a card is dragged to another column, also an empty one, and that does not open it", async () => {
  const [from, to] = [await placeOf("prices"), await placeIn(2)];
  await mouse("mousePressed", from);
  for (const part of [0.1, 0.5, 1]) await mouse("mouseMoved", { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part });
  await has(".board section.over", "Waiting");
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
  await press("ArrowLeft");
  await has(".task-card.chosen", "prices");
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
  await has(".task-card.chosen", "header");
  await press("ArrowLeft");
  await has(".task-card.chosen", "prices");
  await press("ArrowUp");
  await has("#header .agent.chosen", "All");
  await press("ArrowDown");
  await has(".task-card.chosen", "prices");
  await press("ArrowRight");
  await press("Enter");
  await opens("#terminal");
  await gone(".board");
  await click(".view-link", "Board");
  await click(".task-card", "prices");
  await opens("#sales");
  await has("#right", "header");
  await until(() => value('!location.hash'), "no address");
  expect(errors).toEqual([]);
});
