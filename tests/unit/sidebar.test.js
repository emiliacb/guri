import { beforeEach, expect, test } from "bun:test";
import { createSidebars } from "../../src/sidebar.js";

let app, sides, did;
const views = [{ path: "GET /board", title: "Board", icon: "board", place: "center" }, { path: "GET /wiki", title: "Wiki", place: "center", kind: "pages", channel: "wiki" }, { path: "GET /notes", title: "Notes" }];
const chat = (agent, state, more) => ({ agent, state, since: 1, step: "Thinking", ...more });
const withGoals = (...chats) => chats.map((one) => ({ goal: "done", ...one }));

beforeEach(() => {
  did = [];
  const places = [{ id: 1, name: "#sales" }, { id: 2, name: "#sales/may" }, { id: 3, name: "#wiki" }, { id: 4, name: "#wiki/trip" }, { id: 5, name: "#zoo" }, { id: 6, name: "@guri" }].map((one) => ({ usual: "all", ...one }));
  const fresh = new Set();
  app = {
    state: { channel: 5, person: "emilia" }, can: () => true, known: places, fresh, views: () => views, view: () => ({ items: [], loaded: true }), me: () => ({}), agents: () => [{ name: "emilia", model: null }, { name: "ana", model: null }, { name: "guri", model: "one" }, { name: "claude", model: "two" }],
    places: () => places, placeName: (id) => places.find((one) => one.id === id)?.name ?? "", work() {}, unseen: (id) => Number(fresh.has(id)), hasFailed: () => false, master: () => "m", refresh() {}, hosts: () => [],
  };
  const say = (what) => (...given) => { did.push([what, ...given].join(" ")); return Promise.resolve(); };
  sides = createSidebars({ app, go: say("go"), edit: (path, input) => say(path)(JSON.stringify(input)), seek: say("seek"), view: say("view"), mine: () => [[{ title: "Settings", run: say("settings") }], [{ title: "Log out", run: say("quit") }]], whole: true });
});
const titles = (where = "left") => sides.sidebar(where).rows.map(({ title }) => title);
const chosen = () => { const { rows, chosen: at } = sides.sidebar("left"); return rows[at]?.title; };

test("the views of the center are links over the channels, and the person is below them", () => {
  expect(titles()).toEqual(["Board", "Wiki", "#sales", "#zoo", "@ana", "@guri", "emilia"]);
  expect(sides.sidebar("left").tabs.map(({ title }) => title)).toEqual(["Channels", "Notes"]);
  const { rows, current } = sides.sidebar("left");
  expect(rows[current].title).toBe("#zoo");
  app.state.center = { path: "GET /wiki" };
  expect(sides.sidebar("left").current).toBe(1);
});

test("the channels of a view that the screen shows nowhere are with the others", () => {
  const { rows } = createSidebars({ app }).sidebar("left");
  expect(rows.map(({ title }) => title)).toContain("#wiki");
});

test("what is new in the channels that a view shows is a mark in its link", () => {
  app.fresh.add(4);
  expect(sides.sidebar("left").rows.filter(({ news }) => news).map(({ title }) => title)).toEqual(["Wiki"]);
  expect(sides.news()).toEqual({ left: true, right: false });
});

test("the chats are at the right by their part, and not with the conversations", () => {
  sides.enter("right");
  expect(sides.sidebar("right")).toMatchObject({ rows: [], onBar: true });
  for (const key of ["down", "up", "right", "left"]) sides.press(key);
  expect(sides.where()).toBe("right");
  sides.close();
  app.known.push(...withGoals({ id: 7, name: "@guri/publish it", usual: "all", progress: chat("guri", "waiting", { step: "Not started" }) }, { id: 8, name: "@claude/prices", usual: "all", progress: chat("claude", "needs", { needs: { text: "Which one?" } }) }, { id: 9, name: "@guri/texts", usual: "all", progress: chat("guri", "archived", { result: "ready" }) }));
  expect(titles()).toEqual(["Board", "Wiki", "#sales", "#zoo", "@ana", "@guri", "emilia"]);
  expect(titles("right")).toEqual(["prices", "Waiting", "Archived"]);
  app.fresh.add(7);
  expect(sides.news()).toEqual({ left: false, right: true });

  sides.enter("right");
  sides.press("down");
  sides.press("down");
  sides.press("enter");
  expect(titles("right")).toEqual(["prices", "Waiting", "Archived", "texts"]);
  sides.press("down");
  sides.press(" ");
  expect(did).toEqual(["go 9"]);
  sides.press("down");
  sides.press("right");
  expect(titles("right")).toEqual(["guri", "Waiting", "Archived", "texts"]);
  expect(sides.sidebar("right").tabs.map(({ title, current }) => title + (current ? "*" : ""))).toEqual(["All", "guri*", "claude"]);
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

test("the arrows go through the links and the person, and Enter opens each one", () => {
  sides.enter("left");
  expect(chosen()).toBe("#zoo");
  for (const key of ["up", "up", "up"]) sides.press(key);
  expect(chosen()).toBe("Wiki");
  sides.press(" ");
  expect([did.join(), sides.isOpen()]).toEqual(["view GET /wiki", true]);
  sides.enter("left", 1);
  sides.press("up");
  expect(sides.sidebar("left").onBar).toBe(true); // the tabs are between the links and the channels

  sides.enter("left", "me");
  expect(sides.press("m")).toBe(false); // nothing moves it, so it is for the text
  sides.enter("left", "me");
  sides.press("enter");
  expect(sides.question().items.map(({ title }) => title)).toEqual(["Settings", "Log out"]);
  sides.press("down");
  sides.press("enter");
  expect([did.at(-1), sides.isOpen()]).toEqual(["quit", true]);
});

test("a channel moves only among the ones of its level", () => {
  sides.enter("left", 5);
  for (const key of ["m", "down", "up"]) sides.press(key);
  expect(did).toEqual(['PATCH /channels/:channel {"channel":5,"before":1}']);
});

test("a click does the same, and the keys stay in the text", () => {
  sides.click("left", "link GET /board");
  expect(did).toEqual(["view GET /board"]);
  sides.click("left", "me");
  sides.pick(0);
  expect([did.at(-1), sides.isOpen()]).toEqual(["settings", false]);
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
  expect([sides.news(), sides.sidebar("right").rows[1].news]).toEqual([{ left: true, right: false }, undefined]);
  app.fresh.delete(9);
  app.state.channel = 8;
  app.fresh.add(8);
  expect([sides.news(), sides.sidebar("right").rows[0].news]).toEqual([{ left: false, right: true }, true]);
  app.state.channel = 7;
  expect(sides.near(1, true)).toBe(8);
  app.fresh.delete(8);
  app.state.channel = 8;
  sides.click("left", 6); // the row of @guri
  sides.enter("left", 6);
  sides.press("right");
  expect(titles()).toContain("chat");
  app.fresh.add(7);
  expect(sides.news()).toEqual({ left: true, right: false });
});

test("over the chats of an agent is its conversation, the same one as at the left", async () => {
  const row = () => sides.sidebar("right").rows[0];
  expect(sides.sidebar("right")).toMatchObject({ rows: [], note: "No chats with a goal yet" });
  app.state.only = "claude"; // nobody wrote to it yet
  expect(sides.sidebar("right")).toMatchObject({ note: "claude has no chats with a goal yet", rows: [{ part: "chat", title: "claude", text: "No messages yet" }] });
  app.state.only = "guri";
  expect(row()).toMatchObject({ part: "chat", title: "guri" });
  sides.enter("right");
  expect(sides.sidebar("right").chosen).toBe(0);
  sides.press("enter");
  expect(did).toEqual([`go ${row().id}`]);
  app.state.channel = row().id;
  expect(sides.sidebar("right").current).toBe(0);
  expect(sides.sidebar("left").rows[sides.sidebar("left").current].title).toBe("@guri");
});

const inside = (count, above = "#sales", from = 100) => Array.from({ length: count }, (_, i) => ({ id: from + i, name: `${above}/s${i}`, usual: "all" }));
const below = () => titles().slice(2, -1);
const press = (...keys) => keys.forEach((key) => sides.press(key));

test("a channel shows five of what it has inside, also the open one and all with something new, and how many there are", () => {
  app.known.push(...inside(7));
  app.state.channel = 1;
  expect(below()).toEqual(["#sales", "may", "s0", "s1", "s2", "s3", "Show all", "#zoo", "@ana", "@guri"]);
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

  app.fresh.add(6);
  expect(sides.sidebar("left").rows.find(({ back }) => back).alert).toBe(true);
  sides.click("left", 100);
  sides.unfold("left", 100);
  sides.click("left", "all 100");
  expect(below()).toEqual(["#sales/s0", "s0", "s1", "s2", "s3", "s4", "s5", "s6"]);
  sides.enter("left", 200);
  press("left", "left");
  expect(chosen()).toBe("s0");
  expect(below()[0]).toBe("#sales");
  app.state.channel = 5; // somebody went out of it
  expect(below()).toEqual(["#sales", "#zoo", "@ana", "@guri"]);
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
  sides.click("left", 100, { index: 8 });
  expect(did).toEqual(['PATCH /channels/:channel {"channel":100,"before":104}']);
});

test("the options of a channel with others inside look for one of them", () => {
  app.state.channel = 1;
  sides.options("left", 1).flat().find(({ is }) => is === "find").run();
  expect(did).toEqual(["seek [object Object]"]);
});

test("the pages of an open wiki are rows with a parent, which the arrows go in and out of", () => {
  app.known.push({ id: 10, name: "#wiki/trip/food", usual: "all" });
  const pages = [{ channel: 3, title: "Wiki", depth: 0 }, { channel: 4, title: "Trip", depth: 0 }, { channel: 10, title: "Food", depth: 1 }];
  app.view = (path) => (path === "GET /wiki" ? { pages, loaded: true } : { items: [], loaded: true });
  app.state.unfolded = {};
  app.state.channel = 4;
  let naming;
  sides = createSidebars({ app, go() {}, view() {}, whole: true, mine: () => [], pages: { add() {}, naming: () => naming } });
  sides.enter("left");
  const goes = (key) => { sides.press(key); return chosen(); };
  expect(chosen()).toBe("Trip");
  expect([goes("right"), goes("left"), goes("left"), goes("left")]).toEqual(["Food", "Trip", "Trip", "Wiki"]);
  expect([goes("down"), goes("right"), goes("right")]).toEqual(["Trip", "Trip", "Food"]);
  expect(sides.sidebar("left").asks).toBe(false);
  naming = { inside: 4 };
  expect(sides.sidebar("left").asks).toBe(true);
});
