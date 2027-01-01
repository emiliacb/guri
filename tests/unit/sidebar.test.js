import { beforeEach, expect, test } from "bun:test";
import { arranged, changed, sidePartsOf } from "../../src/arrangement.js";
import { createSidebars } from "../../src/sidebar.js";

let app, sides, did;
const views = [{ path: "GET /board", title: "Board", icon: "board", place: "center" }, { path: "GET /wiki", title: "Wiki", place: "center", kind: "pages", channel: "wiki" }, { path: "GET /notes", title: "Notes" }];
const chat = (agent, state, more) => ({ agent, state, since: 1, step: "Thinking", ...more });
const withGoals = (...chats) => chats.map((one) => ({ goal: "done", ...one }));

beforeEach(() => {
  did = [];
  const places = [{ id: 1, name: "#sales" }, { id: 2, name: "#sales/may" }, { id: 3, name: "#wiki" }, { id: 4, name: "#wiki/trip" }, { id: 5, name: "#zoo" }, { id: 6, name: "@guri" }].map((one) => ({ usual: "all", ...one }));
  const [fresh, quiet] = [new Set(), new Set()];
  app = {
    state: { channel: 5, person: "emilia" }, now: Date.now, can: () => true, known: places, fresh, quiet, views: () => views, view: () => ({ items: [], loaded: true }), me: () => ({ sidebars: { favorites: [] } }), agents: () => [{ name: "emilia", model: null }, { name: "ana", model: null }, { name: "guri", model: "one" }, { name: "claude", model: "two" }],
    places: () => places, placeName: (id) => places.find((one) => one.id === id)?.name ?? "", work() {}, unseen: (id) => Number(fresh.has(id)), notifies: (id) => fresh.has(id) && !quiet.has(id), hasFailed: () => false, master: () => "m", refresh() {}, hosts: () => [],
  };
  const say = (what) => (...given) => { did.push([what, ...given].join(" ")); return Promise.resolve(); };
  sides = createSidebars({ app, go: say("go"), edit: (path, input) => say(path)(JSON.stringify(input)), seek: say("seek"), view: say("view"), mine: () => [[{ title: "Log out", run: say("quit") }]] });
});
const PARTS = ["part", "whose", "me"];
/** The rows without the titles of the parts. */
const rowsOf = (where = "left") => sides.sidebar(where).rows.filter(({ apart }) => !PARTS.includes(apart));
const titles = (where) => rowsOf(where).map(({ title }) => title);
const chosen = () => { const { rows, chosen: at } = sides.sidebar("left"); return rows[at]?.title; };

test("what is new in the channels that a view shows is a mark in its title", () => {
  app.fresh.add(4);
  expect(sides.sidebar("left").rows.filter(({ news }) => news).map(({ title }) => title)).toEqual(["Wiki"]);
  expect(sides.calls()).toEqual({ left: true, right: false });
});

test("a row has the mark of what is new by its messages, also in what it hides, and a chat by its state", () => {
  app.known.push(...withGoals({ id: 8, name: "@claude/prices", usual: "all", progress: chat("claude", "needs", { needs: { text: "Which one?" } }) }, { id: 9, name: "@guri/texts", usual: "all", progress: chat("guri", "working") }));
  for (const id of [2, 9]) app.fresh.add(id);
  const marked = (where) => rowsOf(where).filter(({ fresh }) => fresh).map(({ title }) => title);
  expect([marked("left"), marked("right")]).toEqual([["#sales"], ["prices"]]);
});

test("what is new and does not notify has no mark, and the button of its side says nothing", () => {
  for (const id of [2, 5]) app.fresh.add(id);
  app.quiet.add(2);
  const on = (what) => rowsOf().filter((row) => row[what]).map(({ title }) => title);
  expect([on("fresh"), on("notifies"), sides.calls().left]).toEqual([["#sales", "#zoo"], ["#zoo"], true]);
  app.quiet.add(5);
  expect([on("fresh"), on("notifies"), sides.calls().left]).toEqual([["#sales", "#zoo"], [], false]);
});

test("what the other person writes in a chat marks it, and it is the next one that waits", () => {
  app.known.push(...withGoals({ id: 8, name: "@ana/contract", usual: "all", progress: chat("ana", "working", { waits: [] }) }, { id: 9, name: "@guri/texts", usual: "all", progress: chat("guri", "working", { waits: [] }) }));
  app.fresh.add(9);
  const marked = () => rowsOf("right").filter(({ fresh }) => fresh).map(({ title }) => title);
  expect([marked(), sides.near(1, true), sides.calls().right]).toEqual([[], undefined, false]);
  app.fresh.add(8);
  expect([marked(), sides.near(1, true), sides.calls().right]).toEqual([["contract"], 8, true]);
});

test("Favorites is not there while it is empty, and comes for what can go there", () => {
  const favorites = () => sides.sidebar("left").groups.find(({ front }) => front === "favorites");
  expect(favorites()).toBeUndefined();
  sides.moving.take(sides.sidebar("left").rows.find(({ id }) => id === 5));
  expect(favorites().note).toBe("Leave it here");
  sides.moving.leave();
  expect(favorites()).toBeUndefined();
});

test("the chats are at the right by their part, and not with the conversations", () => {
  app.known.push(...withGoals({ id: 7, name: "@guri/publish it", usual: "all", progress: chat("guri", "waiting", { step: "Not started" }) }, { id: 8, name: "@claude/prices", usual: "all", progress: chat("claude", "needs", { needs: { text: "Which one?" } }) }, { id: 9, name: "@guri/texts", usual: "all", progress: chat("guri", "archived", { result: "ready" }) }));
  expect(titles()).toEqual(["#sales", "#zoo", "ana", "guri"]);
  expect(titles("right")).toEqual(["prices", "Waiting", "Archived"]);
  app.fresh.add(7);
  expect(sides.calls()).toEqual({ left: false, right: true });

  sides.enter("right", "/waiting");
  sides.press("down");
  sides.press("enter");
  expect(titles("right")).toEqual(["prices", "Waiting", "Archived", "texts"]);
  sides.press("down");
  sides.press(" ");
  expect(did).toEqual(["go 9"]);
  sides.enter("right", "whose work");
  sides.press("right");
  expect(titles("right")).toEqual(["guri", "Waiting", "Archived", "texts"]);
  expect(sides.sidebar("right").rows.find(({ apart }) => apart === "whose").tabs.map(({ title, current }) => title + (current ? "*" : ""))).toEqual(["All", "guri*", "claude"]);
  sides.press("tab");
  expect(sides.sidebar("left").focused).toBe(true);
});

test("the next conversation is the one below, and the next one that waits can be in a page, in a closed row or in a chat", () => {
  const goes = (step, waits) => { app.state.channel = sides.near(step, waits) ?? app.state.channel; return app.placeName(app.state.channel); };
  expect([goes(1), goes(1), goes(-1), goes(-1)]).toEqual(["@guri", "#sales", "@guri", "#zoo"]);
  expect([goes(-1), goes(1)]).toEqual(["#sales", "#sales/may"]); // the one on the screen is open
  expect(sides.near(1, true)).toBeUndefined();

  app.known.push(...withGoals({ id: 7, name: "@claude/prices", usual: "all", progress: chat("claude", "needs") }, { id: 8, name: "@claude/header", usual: "all", progress: chat("claude", "working") }));
  app.state.only = "guri"; // the tab of another agent
  Object.assign(app.state, { channel: 5 });
  for (const id of [2, 4, 8]) app.fresh.add(id);
  expect([goes(1, true), goes(1, true), goes(1, true), goes(-1, true)]).toEqual(["@claude/prices", "#wiki/trip", "#sales/may", "#wiki/trip"]);
  app.state.channel = 8; // not in what is seen
  expect([goes(1)]).toEqual(["#sales"]);
});

test("a chat can be stopped while it works, and archived until it is", () => {
  app.known.push(...withGoals(...["working", "waiting", "done", "archived"].map((state, i) => ({ id: 7 + i, name: `@guri/${state}`, usual: "all", progress: chat("guri", state) }))));
  const about = (id) => sides.options("right", id).flat().map(({ title }) => title).filter((title) => /it$/.test(title));
  for (const part of ["waiting", "done", "archived"]) sides.click("right", `/${part}`);
  expect([7, 8, 9, 10].map(about)).toEqual([["Stop it", "Archive it"], ["Archive it"], ["Archive it"], []]);
  for (const { is, run } of sides.options("right", 7).flat()) if (["stop", "archive"].includes(is)) run();
  expect(did).toEqual(['DELETE /channels/:channel/turn {"channel":7}', 'POST /channels/:channel/archive {"channel":7}']);
  expect(sides.options("right", "/archived").flat().map(({ title }) => title)).toEqual(["Fold"]);
});

test("the arrows go through the titles and the person, and Enter opens each one", () => {
  sides.enter("left", "part GET /wiki");
  sides.press("up");
  expect(chosen()).toBe("Board");
  sides.press("enter");
  expect(did.at(-1)).toBe("view GET /board");
  sides.enter("left", "me");
  expect(sides.press("m")).toBe(false); // nothing moves it, so it is for the text
  sides.enter("left", "me");
  sides.press("enter");
  expect(sides.question().items.map(({ title }) => title)).toEqual(["Log out"]);
  sides.press("enter");
  expect(did.at(-1)).toBe("quit");
});

test("/ looks for a channel by its name from any row", () => {
  for (const id of [5, "me", "part GET /wiki"]) {
    sides.enter("left", id);
    expect(sides.press("/")).toBe(true);
  }
  expect(did).toEqual(["seek #", "seek #", "seek #"]);
});

test("a channel moves only among the ones of its level", () => {
  sides.enter("left", 5);
  for (const key of ["m", "down", "up"]) sides.press(key);
  expect(did).toEqual(['PATCH /channels/:channel {"channel":5,"before":1}']);
});

test("a click does the same, and the keys stay in the text", () => {
  sides.click("left", "part GET /board");
  expect(did).toEqual(["view GET /board"]);
  sides.click("left", "me");
  sides.pick(0);
  expect([did.at(-1), sides.isOpen()]).toEqual(["quit", false]);
  sides.click("left", "me");
  sides.press("escape");
  expect(sides.isOpen()).toBe(false);
});

test("another click on the open channel folds what it has inside, the next one shows it, and one that opens it shows it too", () => {
  sides.click("left", 1);
  app.state.channel = 1;
  expect([did.at(-1), titles().includes("may")]).toEqual(["go 1", true]);
  const before = did.length;
  sides.click("left", 1);
  expect(titles().includes("may")).toBe(false);
  sides.click("left", 1);
  expect(titles().includes("may")).toBe(true);
  sides.click("left", 1);
  expect([did.length, titles().includes("may")]).toEqual([before, false]);
  app.state.channel = 5;
  sides.click("left", 1);
  app.state.channel = 1;
  expect([did.at(-1), titles().includes("may")]).toEqual(["go 1", true]);
});

test("a subchannel without a goal is with the conversations, also if it was a chat, and one with a goal is at the right too, or only there with its news if a bot opened it", () => {
  app.known.push({ id: 7, name: "@guri/chat", usual: "all", progress: chat("guri", "needs") }, { id: 8, name: "#sales/june", goal: "it is sold", byBot: true }, { id: 9, name: "#sales/july", usual: "all", goal: "it is sold" });
  app.state.channel = 8;
  expect(titles("right")).toEqual(["june", "july"]);
  app.state.channel = 9;
  expect(titles()).toContain("july");
  expect(titles()).not.toContain("june");
  expect(sides.options("left", 9).flat().map(({ is }) => is)).toContain("rename");
  app.fresh.add(9);
  expect([sides.calls(), rowsOf("right")[1].news]).toEqual([{ left: true, right: false }, undefined]);
  app.fresh.delete(9);
  app.state.channel = 8;
  app.fresh.add(8);
  expect([sides.calls(), rowsOf("right")[0].news]).toEqual([{ left: false, right: true }, true]);
  app.state.channel = 7;
  expect(sides.near(1, true)).toBe(8);
  app.fresh.delete(8);
  app.state.channel = 8;
  sides.click("left", 6); // the row of @guri
  sides.enter("left", 6);
  sides.press("right");
  expect(titles()).toContain("chat");
  app.fresh.add(7);
  expect(sides.calls()).toEqual({ left: true, right: false });
});

test("over the chats of an agent is its conversation, the same one as at the left", async () => {
  const row = () => rowsOf("right")[0];
  const note = () => sides.sidebar("right").groups[0].note;
  expect([titles("right"), note()]).toEqual([[], "No chats with a goal yet"]);
  app.state.only = "claude"; // nobody wrote to it yet
  expect(note()).toBe("claude has no chats with a goal yet");
  expect(row()).toMatchObject({ part: "chat", title: "claude", text: "No messages yet" });
  app.state.only = "guri";
  expect(row()).toMatchObject({ part: "chat", title: "guri" });
  sides.enter("right", row().id);
  sides.press("enter");
  expect(did).toEqual([`go ${row().id}`]);
  app.state.channel = row().id;
  expect(sides.sidebar("right").rows[sides.sidebar("right").current]).toMatchObject({ part: "chat" });
  expect(sides.sidebar("left").rows[sides.sidebar("left").current].title).toBe("guri");
});

const inside = (count, above = "#sales", from = 100) => Array.from({ length: count }, (_, i) => ({ id: from + i, name: `${above}/s${i}`, usual: "all" }));
const below = () => sides.sidebar("left").groups.find(({ front }) => front === "channels").rows.map(({ title }) => title);
const press = (...keys) => keys.forEach((key) => sides.press(key));

test("a channel shows five of what it has inside, also the open one and all with something new, and how many there are", () => {
  app.known.push(...inside(7));
  app.state.channel = 1;
  expect(below()).toEqual(["#sales", "may", "s0", "s1", "s2", "s3", "Show all", "#zoo"]);
  expect(sides.sidebar("left").rows.find(({ title }) => title === "Show all").count).toBe(8);
  app.state.channel = 106;
  expect(below().slice(1, 7)).toEqual(["may", "s0", "s1", "s2", "s6", "Show all"]);
  for (const id of [100, 101, 102, 103, 104, 105]) app.fresh.add(id);
  expect(below().slice(1, 9)).toEqual(["s0", "s1", "s2", "s3", "s4", "s5", "s6", "Show all"]);
  app.known.push(...inside(1, "#sales/may", 200));
  app.fresh.add(200);
  expect(below().slice(1, 3)).toEqual(["may", "s0"]); // what is new inside it is seen too
});

test("Show all gives the list to that channel, with the keys, and Left gives it back", () => {
  app.known.push(...inside(60), ...inside(7, "#sales/s0", 200), { id: 300, name: "#sales/old", progress: chat("guri", "archived") }, { id: 301, name: "#sales/old/one" });
  app.state.channel = 1;
  sides.enter("left", "all 1");
  press("enter");
  expect(chosen()).toBe("#sales");
  expect(below().slice(0, 3)).toEqual(["#sales", "may", "s0"]);
  expect(below().at(-1)).toBe("Archived");
  expect(below()).toHaveLength(52);
  expect(sides.sidebar("left").isShort).toBe(true);
  sides.enter("left", 148);
  press("down");
  expect(chosen()).toBe("s49");
  expect(sides.sidebar("left").isShort).toBe(false);
  sides.click("left", "/archive of a channel");
  expect(below().slice(-3)).toEqual(["Archived", "old", "old/one"]);

  sides.click("left", 100);
  sides.unfold("left", 100);
  sides.click("left", "all 100");
  expect(below()).toEqual(["#sales/s0", "s0", "s1", "s2", "s3", "s4", "s5", "s6"]);
  sides.enter("left", 200);
  press("left", "left");
  expect(chosen()).toBe("s0");
  expect(below()[0]).toBe("#sales");
  app.state.channel = 5; // somebody went out of it
  expect(below()).toEqual(["#sales", "#zoo"]);
});

test("what is archived is seen while it has something new, and one that has all the list is not in it", () => {
  app.known.push(...inside(7), { id: 303, name: "#wiki/old page", status: "archived" }, { id: 300, name: "#sales/old", progress: chat("guri", "archived") }, { id: 301, name: "#sales/old/one" }, { id: 302, name: "#sales/old/two" });
  app.state.channel = 1;
  expect(below()).not.toContain("old");
  app.fresh.add(301);
  expect(below()).toContain("old");
  app.fresh.clear();
  sides.click("left", "all 1");
  expect(below().at(-1)).toBe("Archived");
  sides.click("left", 104);
  app.known.find(({ id }) => id === 1).progress = chat("guri", "archived");
  sides.click("left", "/archive of a channel");
  expect(below().slice(0, 3)).toEqual(["#sales", "may", "s0"]);
  expect(below().slice(-4)).toEqual(["Archived", "old", "old/one", "old/two"]);
  const depthOf = (title) => sides.sidebar("left").rows.find((row) => row.title === title).depth;
  expect(depthOf("old")).toBe(depthOf("may")); // the title Archived is no level of its own
});

test("a subchannel that is left below the last one that is seen goes before the first one that is not", () => {
  app.known.push(...inside(7));
  app.state.channel = 1;
  const { rows } = sides.sidebar("left");
  sides.click("left", 100, { index: rows.findIndex(({ title }) => title === "s3") + 1 });
  expect(did).toEqual(['PATCH /channels/:channel {"channel":100,"before":104}']);
});

test("the options of a channel with others inside look for one of them", () => {
  app.state.channel = 1;
  sides.options("left", 1).flat().find(({ is }) => is === "find").run();
  expect(did).toEqual(["seek [object Object]"]);
});

test("a click on the open row folds what it has inside, and the keys go back to the text", () => {
  app.state.channel = 1;
  app.state.unfolded = {};
  sides.enter("left");
  sides.click("left", 1);
  expect([titles().includes("may"), sides.isOpen()]).toEqual([false, false]);
  sides.enter("left");
  sides.click("left", 1);
  expect([titles().includes("may"), sides.isOpen(), did]).toEqual([true, false, []]);
});

test("the pages of an open wiki are rows with a parent, which the arrows go in and out of", () => {
  app.known.push({ id: 9, name: "#wiki/home", usual: "all" }, { id: 10, name: "#wiki/trip/food", usual: "all" });
  const pages = [{ channel: 9, title: "Home" }, { channel: 4, title: "Trip" }, { channel: 10, title: "Food" }];
  app.view = (path) => (path === "GET /wiki" ? { pages, loaded: true } : { items: [], loaded: true });
  app.state.unfolded = {};
  app.me = () => ({ sidebars: { favorites: [], places: changed(arranged(undefined, sidePartsOf(views)), { part: "GET /wiki", side: "left", before: "direct" }) } });
  app.state.channel = 4;
  sides = createSidebars({ app, go() {}, view() {}, mine: () => [] });
  sides.enter("left");
  const goes = (key) => { sides.press(key); return chosen(); };
  expect(chosen()).toBe("Trip");
  expect([goes("right"), goes("left"), goes("left"), goes("left")]).toEqual(["Food", "Trip", "Trip", "Wiki"]);
  expect([goes("down"), goes("down"), goes("right"), goes("right")]).toEqual(["Home", "Trip", "Trip", "Food"]);
  expect(sides.sidebar("left").asks).toBe(false);
  sides.askPage(4);
  expect(sides.sidebar("left").asks).toBe(true);
});
