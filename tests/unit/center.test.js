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
  const views = [{ path: "GET /list", title: "Notes" }, { path: "GET /board", title: "Board", kind: "board" }, { path: "GET /wiki", title: "Wiki", kind: "pages", channel: "wiki" }];
  const names = { 4: "#sales", 5: "#wiki", 6: "#wiki/trip" };
  app = { state: { channel: 4 }, views: () => views, view: (path) => ({ loaded: true, ...readView(data[path]) }), unseen: (id) => id === 1 ? 2 : 0, places: () => [], agents: () => [{ name: "guri", model: "one" }, { name: "claude", model: "two" }], placeName: (id) => names[id] ?? "", master: () => "m", refresh: (path) => did.push(`refresh ${path}`) };
  center = createCenter({ app, act: (path, action, stays) => did.push(`${action.title} ${stays}`), edit: async (path, input) => { did.push(`${path} ${JSON.stringify(input)}`); return { join: 9 }; }, go: (channel) => did.push(`go ${channel}`), seek: (start) => did.push(`seek ${start}`), change: ({ content }) => did.push(`change ${content.text}`), pickFrom: () => {}, redraw() {} });
});
const press = (...keys) => keys.map((key) => center.press(key)).at(-1);

test("a list covers the conversation, with the rows of each status together", () => {
  expect([center.shown(), press("down")]).toEqual([undefined, undefined]);
  center.open("GET /list");
  expect(center.shown()).toMatchObject({ kind: "list", title: "Notes", note: "", rows: [{ title: "now" }, { header: "doing" }, { title: "later", news: true }] });
  expect([center.covers(), center.chosen(), center.ways().map(({ text }) => text).join(" · ")]).toEqual([true, 2, "Enter open · s stop · Escape goes back"]);
  press("s", "down", "enter", "x", "#");
  expect(did).toEqual(["stop true", "open false", "seek #"]);
  expect([press("left"), press("\x03"), press("x")]).toEqual([undefined, undefined, true]); // the sides are next to it, Ctrl+C closes the screen, and there is nowhere to write
  expect([center.leave(), center.covers(), center.leave()]).toEqual([true, false, false]);
});

test("a board has the cards of one agent or of all, and the arrows go over an empty column", () => {
  center.open("GET /board");
  press("right");
  expect(center.chosen()).toBe(3);
  expect(press("right")).toBe(undefined);
  press("left", "down");
  expect(center.chosen()).toBe(2);
  app.state.only = "claude";
  expect(center.shown().columns.map(({ cards }) => cards.map(({ id }) => id))).toEqual([[2], [], [3]]);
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
  center.open("GET /wiki");
  expect(did).toEqual(["go #wiki"]);
  app.state.channel = 5;
  expect([center.covers(), center.hasInput(), center.chosen()]).toEqual([false, false, "text"]);
  press("up", "up", "enter");
  center.run("link New one");
  center.run("link trip");
  expect(did.slice(1)).toEqual(["go 6", 'POST /wiki/pages {"name":"New one"}', "go 6"]);
  press("x");
  expect(did.slice(4)).toEqual([]); // there is nowhere to write
  center.run("text", "e");
  expect(did.slice(4)).toEqual(["change see [[trip]] and [[New one]]"]);
  app.state.editing = {};
  expect(center.hasInput()).toBe(true);
  app.state.channel = 6;
  expect(center.shown()).toMatchObject({ page: undefined, note: "…" }); // the one that is there is still of the other channel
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

test("what is half written in a page is not verified where it is on the screen, and a terminal has what is saved there", () => {
  app.state.channel = 5;
  app.state.half = { [center.shown().page.text.id]: { from: 1, written: "half" } };
  press("v");
  expect(did).toEqual(['POST /wiki/pages/verify {"channel":5,"from":"2.1"}']);
  const screen = createCenter({ app, showsHalf: true, edit: async (path) => { did.push(path); }, redraw() {} });
  screen.press("v");
  expect(did).toHaveLength(1);
  app.state.half = {};
  screen.press("v");
  expect(did).toHaveLength(2);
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
  center = createCenter({ app, changes: { ask: () => {}, of: () => ({ log: [{ id: 1, by: "ana", at: 1, was: { text: "one" } }] }) }, redraw: () => {} });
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
  expect(center.shown()).toMatchObject({ kind: "profile", name: "guri", role: "Agent · one", about: expect.stringContaining("Ask an agent") });
  expect([center.covers(), center.leave(), center.covers()]).toEqual([true, true, false]);
});

test("a link goes to its heading when its page is there, also from a message", async () => {
  const wiki = data["GET /wiki"];
  data["GET /wiki/pages"] = { ...wiki, page: undefined };
  data["GET /wiki"] = { ...wiki, page: { ...wiki.page, outline: [{ title: "Plan", depth: 0 }, { title: "Food", depth: 0 }], body: { ...wiki.page.body, text: "# Plan\n\n# Food\n\n[[#plan]]" } } };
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
  center.follow("New one#x");
  expect(did.at(-1)).toBe('POST /wiki/pages {"name":"New one"}');
  data["GET /wiki"] = wiki;
});
