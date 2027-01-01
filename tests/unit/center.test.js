import { beforeEach, expect, test } from "bun:test";
import { createCenter } from "../../src/center.js";
import { when } from "../../src/thread.js";
import { readView } from "../../src/view.js";

const open = (channel) => [{ title: "open", path: "GET /channels/:channel", input: { channel } }];
const data = {
  "GET /list": { title: "Notes", rows: [{ id: 1, title: "later", status: "doing", actions: open(1) }, { id: 2, title: "now", actions: [...open(2), { title: "stop", key: "s", path: "x" }] }] },
  "GET /board": { kind: "board", columns: [{ title: "a", cards: [{ id: 1, title: "one", agent: "guri", actions: open(1) }, { id: 2, title: "two", agent: "claude", actions: open(2) }] }, { title: "b" }, { title: "c", cards: [{ id: 3, title: "three", agent: "claude", actions: open(3) }] }] },
  "GET /wiki": { kind: "pages", pages: [{ name: "Home", title: "Wiki", channel: 5, link: "wiki" }, { name: "Trip", channel: 6 }], page: { channel: 5, title: "Wiki", body: { id: 1, text: "see [[trip]] and [[New one]]", from: "2.1", edited: true }, chats: [] } },
};
let did, app, center;
beforeEach(() => {
  did = [];
  const views = [{ path: "GET /list", title: "Notes" }, { path: "GET /board", title: "Board", kind: "board" }, { path: "GET /wiki", title: "Wiki", kind: "pages", channel: "wiki", paths: { list: "GET /wiki/pages", create: "POST /wiki/pages", save: "PATCH /wiki/pages", verify: "POST /wiki/pages/verify" } }];
  const names = { 4: "#sales", 5: "#wiki", 6: "#wiki/trip" };
  app = { state: { channel: 4 }, views: () => views, view: (path) => ({ loaded: true, ...readView(data[path]) }), unseen: (id) => id === 1 ? 2 : 0, notifies: (id) => id === 1, places: () => [], agents: () => [{ name: "guri", model: "one" }, { name: "claude", model: "two" }], placeName: (id) => names[id] ?? "", master: () => "m", refresh: (path) => did.push(`refresh ${path}`), part: (_, draw) => draw() };
  center = createCenter({ app, column() {}, askPage: () => did.push("asks for a page"), act: (path, action, stays) => did.push(`${action.title} ${stays}`), edit: async (path, input) => { did.push(`${path} ${JSON.stringify(input)}`); return { join: 9 }; }, go: (channel) => did.push(`go ${channel}`), seek: (start) => did.push(`seek ${start}`), change: ({ content }) => did.push(`change ${content.text}`), pickFrom: () => {}, redraw() {} });
});
const press = (...keys) => keys.map((key) => center.press(key)).at(-1);

test("a list covers the conversation, with the rows of each status together", () => {
  expect([center.shown(), press("down")]).toEqual([undefined, undefined]);
  center.open("GET /list");
  expect(center.shown()).toMatchObject({ kind: "list", title: "Notes", note: "", rows: [{ title: "now" }, { header: "doing" }, { title: "later", news: true, notifies: true }] });
  expect([center.covers(), center.chosen(), center.ways().map(({ text }) => text).join(" · ")]).toEqual([true, 2, "Enter open · s stop · Ctrl+O options · Escape goes back"]);
  press("s", "down", "enter", "x", "#");
  expect(did).toEqual(["stop true", "open false", "seek #"]);
  expect([press("left"), press("\x03"), press("x")]).toEqual([undefined, undefined, true]); // the sides are next to it, Ctrl+C closes the screen, and there is nowhere to write
  expect([center.leave(), center.covers(), center.leave()]).toEqual([true, false, false]);
});

test("the arrows go over an empty column of a board, and the agent of the right sidebar does not change it", () => {
  center.open("GET /board");
  press("right");
  expect(center.chosen()).toBe(3);
  expect(press("right")).toBe(undefined);
  press("left", "down");
  expect(center.chosen()).toBe(2);
  app.state.only = "claude";
  expect(center.shown().columns.map(({ cards }) => cards.map(({ id }) => id))).toEqual([[1, 2], [], [3]]);
});

test("the filters of a board are over its cards and before them, and what is chosen is seen before it is kept", async () => {
  const { columns } = data["GET /board"];
  const card = (id, agent, needs) => ({ id, title: `card ${id}`, agent, needs, last: 100 - id, actions: open(id) });
  const chosen = { agents: [], active: "any", needs: false, sort: "last", hand: [] };
  Object.assign(data["GET /board"], { filters: { path: "PUT /board/filters", chosen }, columns: [{ title: "a", cards: [card(1, "guri"), card(2, "claude", true), card(3, "guri")] }, { title: "b", cards: [card(4, "claude")] }] });
  const all = () => center.shown().columns.map(({ cards }) => cards.map(({ id }) => id));
  const saved = () => did.map((one) => one.replace("PUT /board/filters ", ""));
  center.open("GET /board");
  expect([center.chosen(), center.shown().filters]).toMatchObject([1, { open: false, on: 0, all: 4, seen: 4, groups: [] }]);
  press("up", "enter", "down", "enter");
  expect([center.chosen(), all(), center.shown().filters]).toMatchObject(["agents claude", [[2], [4]], { open: true, on: 1, seen: 2 }]);
  press("right");
  expect(center.chosen()).toBe(2);
  press("left", "left", "up", "right", "enter"); // Clear is beside the button
  expect([center.chosen(), all()]).toEqual(["filters", [[1, 2, 3], [4]]]);
  center.run("needs needs");
  center.run("agents guri");
  expect(center.shown()).toMatchObject({ note: "No chat fits these filters.", filters: { on: 2, seen: 0, all: 4 } });
  center.run("clear");
  await Bun.sleep(0);
  expect(saved()).toEqual(['{"agents":["claude"]}', '{"agents":[],"active":"any","needs":false}', '{"needs":true}', '{"agents":["guri"]}', '{"agents":[],"active":"any","needs":false}']);

  did = [];
  press("down", "right", "m", "down", "down", "up", "enter"); // one place below
  expect([all()[0], center.shown().filters.sort]).toEqual([[2, 1, 3], "hand"]);
  center.run("agents guri");
  await center.move(3, 0, 0); // over the first one that is seen
  center.run("clear");
  expect(all()[0]).toEqual([2, 3, 1]);
  await center.move(3, 0, 1); // where it is
  await Bun.sleep(0);
  expect(saved()).toEqual(['{"sort":"hand","hand":[2,1,3,4]}', '{"agents":["guri"]}', '{"sort":"hand","hand":[2,3,1,4]}', '{"agents":[],"active":"any","needs":false}']);
  expect([center.leave(), center.shown()?.filters.open]).toEqual([true, false]);

  app.state.filtering = true;
  center.run("sort last");
  app.state.filtering = false;
  await Bun.sleep(0);
  did = [];
  press("down", "m", "right");
  expect(center.ways().map(({ text }) => text)).not.toContain("↑ ↓ order it");
  press("down", "up", "enter"); // in another column the last activity says the place
  await Bun.sleep(0);
  expect([did.filter((one) => one.startsWith("PUT")), center.shown().filters.sort]).toEqual([[], "last"]);

  data["GET /board"].columns = columns;
  delete data["GET /board"].filters;
});

test("the arrows choose two days in the calendar of the filters", () => {
  const YEAR = new Date().getFullYear() + 1; // the one of now is not said
  data["GET /board"].filters = { path: "PUT /board/filters", chosen: { agents: [], active: { from: `${YEAR}-03-10`, to: `${YEAR}-03-12` }, needs: false, sort: "last", hand: [] } };
  app.state.filtering = true;
  center.open("GET /board");
  const days = () => center.shown().filters.groups.find(({ name }) => name === "active").rows.at(-1);
  expect(days().calendar).toMatchObject({ title: `March ${YEAR}`, at: undefined });
  center.run("active between", undefined, true);
  press("down", "enter"); // the first day again, a week later
  expect(days().text).toBe(`19 Mar ${YEAR} – …`);
  press("left", "left", "enter");
  expect(days()).toMatchObject({ text: `17 Mar ${YEAR} – 19 Mar ${YEAR}`, calendar: { at: undefined } });
  center.run("active between", undefined, true);
  expect([center.leave(), center.covers()]).toEqual([true, true]); // only the calendar leaves the keys
  for (const leaves of ["forget", "rest"]) { // a click, and another chat
    center.run("active between", undefined, true);
    expect(days().calendar.at).toBe(`${YEAR}-03-17`);
    center[leaves]();
    expect(days().calendar.at).toBeUndefined();
  }
  delete data["GET /board"].filters;
});

test("the master key takes a card to another column, also an empty one, and only leaving it there says so", async () => {
  const drop = (status) => ({ path: "PATCH /channels/:channel", input: { status }, as: "channel" });
  const card = (id, since) => ({ id, title: `card ${id}`, since, actions: open(id) });
  const { columns } = data["GET /board"];
  data["GET /board"].columns = [{ title: "a", drop: drop("a"), cards: [card(1, 30), card(2, 10)] }, { title: "b", drop: drop("b") }, { title: "c", drop: drop("c"), cards: [card(3, 40), card(4, 20)] }];
  const all = () => center.shown().columns.map(({ cards }) => cards.map(({ id }) => id));
  const hints = () => center.ways().map(({ text }) => text).join(" · ");
  center.open("GET /board");
  expect(hints()).toBe("Enter open · m takes it · Escape goes back");
  press("m", "left", "right");
  expect([all(), center.chosen(), hints()]).toEqual([[[2], [1], [3, 4]], 1, "← → move it · Enter leaves it there · Escape puts it back"]);
  press("down", "right", "right");
  expect(all()).toEqual([[2], [], [3, 1, 4]]); // the newest first
  expect([center.leave(), all(), center.covers(), did]).toEqual([true, [[1, 2], [], [3, 4]], true, []]);
  press("m", "right", "enter");
  expect([all()[1], did]).toEqual([[1], ['PATCH /channels/:channel {"status":"b","channel":1}']]);
  await Bun.sleep(0);
  expect(did.at(-1)).toBe("refresh GET /board");
  await center.move(3, 2); // it is there already
  expect(did).toHaveLength(2);
  data["GET /board"].columns = columns;
  expect([press("m"), center.holds()]).toEqual([true, false]);
});

test("a channel that a view of pages keeps is a page", () => {
  app.state.channel = 5;
  expect([center.covers(), center.hasInput(), center.chosen()]).toEqual([false, false, "text"]);
  press("up", "up", "enter");
  center.run("link New one");
  center.run("link trip");
  expect(did).toEqual(["go 6", 'POST /wiki/pages {"name":"New one"}', "go 6"]);
  press("x");
  expect(did.slice(3)).toEqual([]); // there is nowhere to write
  center.run("text", "e");
  expect(did.slice(3)).toEqual(["change see [[trip]] and [[New one]]"]);
  app.state.editing = {};
  expect(center.hasInput()).toBe(true);
  app.state.channel = 6;
  expect(center.shown()).toMatchObject({ page: undefined, note: "…" }); // the one that is there is still of the other channel
});

test("the wiki opens its start, whose rows go to their pages, and with no pages there is what makes one", () => {
  app.can = () => true;
  center.open("GET /wiki");
  expect(center.shown()).toMatchObject({ kind: "places", title: "Wiki", note: "Choose one at the left.", adds: [] });
  expect(did).toEqual([]);
  const { pages } = data["GET /wiki"];
  data["GET /wiki"].start = [{ title: "Opened lately", rows: [{ channel: 6, title: "Trip", text: "" }] }];
  expect(center.shown()).toMatchObject({ note: "", start: [{ title: "Opened lately" }], under: "" });
  expect(center.stops().map(({ id }) => id)).toEqual(["row 0 0"]); // it is no page: there is nothing to edit
  center.run("row 0 0");
  expect(did.splice(0)).toEqual(["go 6"]);
  Object.assign(data["GET /wiki"], { pages: [], start: [] });
  center.open("GET /wiki");
  expect(center.shown()).toMatchObject({ kind: "places", note: "There are no pages yet.", failed: false });
  press("enter");
  expect(did).toEqual(["asks for a page"]);
  data["GET /wiki"].pages = pages;
});

test("a list with nothing to choose does not ask to choose", () => {
  for (const [hasRows, note] of [[true, "Choose one at the left."], [false, ""]]) {
    center = createCenter({ app, column: () => ({ id: "channels", title: "Channels", list: true, isBeside: true, hasRows }), redraw() {} });
    app.state.center = { path: "channels" };
    expect(center.shown()).toMatchObject({ kind: "places", note });
  }
});

test("a page can be asked for while something else is in the center", async () => {
  center.open("GET /board");
  await center.create("Food");
  expect(did).toContain('POST /wiki/pages {"name":"Food"}');
});

test("a page says who edited it and who verified it, and v verifies it", () => {
  const { page } = data["GET /wiki"];
  const saysOf = (changed, verified) => {
    data["GET /wiki"].page = { ...page, changed, verified };
    return center.shown().page.about;
  };
  app.state.channel = 5;
  const [ana, guri] = [{ by: "ana", at: 1 }, { by: "guri", at: 60_001 }];
  const [first, second] = [ana, guri].map(({ at }) => when(at));
  expect([saysOf(), saysOf(ana), saysOf(ana, ana), saysOf(ana, guri)]).toEqual(["", `Edited by ana, ${first}`, `Edited and verified by ana, ${first}`, `Edited by ana, ${first} · Verified by guri, ${second}`]);
  expect([saysOf(ana, { ...ana, until: 2 }), saysOf(ana, { ...ana, until: Date.now() + 60_000 })]).toEqual([`Edited and verified by ana, ${first} · Verification expired`, `Edited and verified by ana, ${first}`]);
  press("v");
  expect(did).toEqual(['POST /wiki/pages/verify {"channel":5,"from":"2.1"}']);
  data["GET /wiki"].page = { ...page, body: { ...page.body, text: "" } };
  expect(center.stops().find(({ id }) => id === "text").does.map(({ key }) => key)).not.toContain("v");
  data["GET /wiki"].page = page;
});

test("what is half written in a page is not verified where it is on the screen, and a terminal shows it too", () => {
  app.state.channel = 5;
  app.state.half = { [center.shown().page.text.id]: { from: 1, written: "half" } };
  press("v");
  expect([center.shown().page.body.text, did]).toEqual(["half", []]);
  const screen = createCenter({ app, column() {}, showsHalf: true, edit: async (path) => { did.push(path); }, redraw() {} });
  screen.press("v");
  expect(did).toHaveLength(0);
  app.state.half = {};
  screen.press("v");
  expect(did).toHaveLength(1);
});

test("a page has its chats until they are over", () => {
  const { page } = data["GET /wiki"];
  data["GET /wiki"].page = { ...page, chats: [7, 8, 9] };
  app.places = () => [{ id: 7, name: "one", progress: { state: "working" } }, { id: 8, name: "two", progress: { state: "done" } }, { id: 9, name: "three", progress: { state: "archived" } }];
  app.state.channel = 5;
  expect(center.shown().page.chats.map(({ id }) => id)).toEqual([7]);
  data["GET /wiki"].page = page;
});

test("what a page said before is restored only when it is seen, and not over what somebody else wrote", async () => {
  const saved = [];
  data["GET /wiki"].page.changed = { by: "ana", at: 1 };
  Object.assign(app, { call: async (path, { text }) => { if (path.startsWith("GET")) return data["GET /wiki"]; saved.push(text); throw Object.assign(new Error("no"), { status: 409 }); } });
  app.state.channel = 5;
  center = createCenter({ app, column() {}, changes: { ask: () => {}, of: () => ({ log: [{ id: 1, by: "ana", at: 1, was: { text: "one" } }] }) }, redraw: () => {} });
  center.run("text", "h");
  press("down", "r");
  expect([center.shown().rows[0].restores, saved]).toEqual([false, []]);
  press("enter", "r");
  await Bun.sleep(0);
  expect([saved, center.covers(), app.state.notice]).toEqual([["one"], false, expect.stringContaining("ana changed it before you")]);
});

test("the profile of whoever wrote a message covers the conversation, and the one of nobody does not open", () => {
  center.openProfile("system");
  expect(center.shown()).toBeUndefined();
  center.openProfile("guri");
  expect(center.shown()).toMatchObject({ kind: "profile", name: "guri", role: "@Guri · Agent · one", about: expect.stringContaining("Ask an agent") });
  expect([center.covers(), center.leave(), center.covers()]).toEqual([true, true, false]);
});

test("a profile has what somebody is doing now, a person as an agent, with what is for who looks first", () => {
  const one = (id, agent, state, since, on) => ({ id, name: `chat ${id}`, progress: { agent, state, since, ...(on && { on }) } });
  app.places = () => [one(1, "ana", "working", 5), one(2, "ana", "done", 9), one(3, "ana", "needs", 1, "emilia"), one(4, "guri", "working", 2), one(5, "ana", "todo", 3, "ana"), one(6, "ana", "archived", 9), one(7, "ana", "working", 6), { id: 8, name: "@ana" }];
  app.agents = () => [{ name: "guri", model: "one" }, { name: "ana" }];
  app.state.person = "emilia";
  const doing = (name) => { center.openProfile(name); const { doing: all, idle } = center.shown(); return [all.map(({ id }) => id), idle]; };
  expect([doing("ana"), doing("guri")]).toEqual([[[3, 7, 1, 5], ""], [[4], ""]]);
  center.run("chat 4");
  expect(did.at(-1)).toBe("go 4");
  app.places = () => [];
  expect(doing("ana")).toEqual([[], "No open chats that you can see"]);
});

test("a link goes to its heading when its page is there, also from a message", async () => {
  const wiki = data["GET /wiki"];
  data["GET /wiki/pages"] = { ...wiki, page: undefined };
  data["GET /wiki"] = { ...wiki, page: { ...wiki.page, body: { ...wiki.page.body, text: "# Plan\n\n# Food\n\n[[#plan]]" } } };
  const seen = () => { center.seen(); return center.seen(); };
  center.follow("wiki#food|eat");
  expect(did).toEqual(["go 5"]);
  app.state.channel = 5;
  expect(seen()).toBe("heading 1");
  center.run("link #plan");
  expect([did.at(-1), seen()]).toEqual(["go 5", "heading 0"]);
  center.follow("trip#none");
  app.state.channel = 6;
  expect(seen()).toBeUndefined();
  Object.assign(app, { messages: () => [] });
  const { view } = app;
  app.view = (path) => path === "GET /wiki" ? { loaded: true, ...readView({ kind: "list" }) } : view(path);
  center.follow("#food"); // from a conversation of a page
  expect(did.at(-1)).toBe("go 6");
  app.view = view;
  center.follow("New one#x");
  expect(did.at(-1)).toBe('POST /wiki/pages {"name":"New one"}');
  data["GET /wiki"] = wiki;
});

test("a row goes into another one that takes it, with the keys or left there, and back if it cannot", async () => {
  const drop = (folder) => ({ path: "POST /move", input: { folder }, as: "id" });
  data["GET /files"] = { rows: [
    { id: "trips", title: "trips", folds: true, drop: drop("trips"), inside: [{ id: "lisbon", title: "lisbon", folds: true, drop: drop("trips/lisbon") }, { id: 1, title: "map", actions: open(1) }] },
    { id: "work", title: "work", folds: true, drop: drop("work") }, { id: 2, title: "report", actions: open(2) },
  ] };
  const items = readView(data["GET /files"]).items;
  app.view = () => ({ loaded: true, kind: "list", items });
  const all = app.views();
  app.views = () => [...all, { path: "GET /files", title: "Files" }];
  const marks = () => center.shown().rows.filter(({ held, aimed }) => held || aimed).map(({ id, held }) => `${id} ${held ? "held" : "aimed"}`);
  const order = () => center.shown().rows.map(({ id, depth }) => `${depth}${id}`).join();
  center.open("GET /files");
  press("up");
  expect([center.chosen(), center.ways().some(({ text }) => text === "m takes it"), center.canTake("trips")]).toEqual([2, true, false]);
  press("m", "down");
  expect([marks(), center.seen(), center.holds()]).toEqual([["trips aimed", "2 held"], "trips", true]);
  press("up");
  expect(marks()).toEqual(["work aimed", "2 held"]);
  center.leave();
  expect([marks(), center.covers(), did]).toEqual([[], true, []]);
  press("m", "m"); // it is left where it was
  press("m", "up", "up", "enter");
  expect([did, order()]).toEqual([['POST /move {"folder":"trips","id":2}'], "0trips,0work"]); // the folder is closed
  await Bun.sleep(0);
  expect(did.at(-1)).toBe("refresh GET /files");

  const other = createCenter({ app, column() {}, edit: async () => undefined, redraw() {} });
  other.open("GET /files");
  const moved = other.moveInto(2, "work");
  expect(other.shown().rows.map(({ id }) => id)).toEqual(["trips", "work"]);
  await moved;
  expect(other.shown().rows.map(({ id }) => id)).toEqual(["trips", "work", 2]);
});
