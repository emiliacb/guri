/** The board in the browser, with the mouse and with the keyboard. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addPlugin, addTasks, createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, open, opens, press, value, write } = createBrowser(guri);

beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  const opens = (channel) => `actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: "${channel}" } }]`;
  addPlugin(guri.dir, "board", `export const read = () => ({ kind: "board", title: "Board", columns: [
    { title: "Needs attention", cards: [{ id: 1, title: "prices", text: "the page of the prices", note: "Which one do people see first?", agent: "helper", mark: true, ${opens("sales")} }] },
    { title: "Working now", cards: globalThis.isWaitingForTests ? [] : [{ id: 2, title: "header", text: "the logo and three links", agent: "guri", live: true, since: Date.now() - 65000, ${opens("terminal")} }] },
    { title: "Waiting", cards: globalThis.isWaitingForTests ? [{ id: 2, title: "header" }] : [] }, { title: "Archived" }] });`, { "GET /board": { function: "read", by: "person", help: "the work", view: "Board", kind: "board", icon: "board", place: "center", order: 0 } });
  addTasks(guri, { "guri/emilia/header": { agent: "guri", by: "emilia", from: null, state: "working", step: "Thinking", since: Date.now(), waits: [], result: "" } });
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
  await has(".task-card .since", "1m 0");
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
  await click("#header [aria-label='Show the right sidebar']");
  await has("#right", "header");
});

test("the tabs of the header leave the work of one agent", async () => {
  await click("#header .agent[title='The work of guri']");
  await gone(".task-card", "prices");
  await click("#header .agent", "All");
  await has(".task-card", "prices");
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
  globalThis.isWaitingForTests = true;
  guri.onRefresh("GET /board");
  await has(".board section:nth-child(3)", "header");
  expect(await value("moved")).toEqual([[2, true]]);
  delete globalThis.isWaitingForTests;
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
  globalThis.isWaitingForTests = true;
  await click(".view-link", "Board");
  await has(".board section:nth-child(3)", "header");
  await click("#left .row .open", "sales");
  await gone(".board");
  delete globalThis.isWaitingForTests;
  guri.onRefresh("GET /board");
  await click(".view-link", "Board");
  await has(".board section:nth-child(2)", "header");
  await Bun.sleep(300);
  expect(await value("moved")).toEqual([]);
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
