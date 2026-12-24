import { beforeEach, expect, test } from "bun:test";
import { createSidebars } from "../../src/sidebar.js";

let app, sides, did;
const views = [{ path: "GET /board", title: "Board", icon: "board", place: "center" }, { path: "GET /wiki", title: "Wiki", place: "center", kind: "pages", channel: "wiki" }, { path: "GET /notes", title: "Notes" }];

beforeEach(() => {
  did = [];
  const places = [{ id: 1, name: "#sales" }, { id: 2, name: "#sales/may" }, { id: 3, name: "#wiki" }, { id: 4, name: "#wiki/trip" }, { id: 5, name: "#zoo" }, { id: 6, name: "@guri" }].map((one) => ({ usual: "all", ...one }));
  const fresh = new Set();
  app = {
    state: { channel: 5, person: "emilia" }, known: places, fresh, views: () => views, view: () => ({ items: [], loaded: true }), statuses: () => [], me: () => ({}), agents: () => [{ name: "emilia", model: null }, { name: "ana", model: null }, { name: "guri", model: "one" }, { name: "claude", model: "two" }],
    places: () => places, placeName: (id) => places.find((one) => one.id === id)?.name ?? "", work() {}, unseen: (id) => Number(fresh.has(id)), hasFailed: () => false, master: () => "m", refresh() {},
  };
  const say = (what) => (...given) => { did.push([what, ...given].join(" ")); return Promise.resolve(); };
  sides = createSidebars({ app, go: say("go"), edit: (path, input) => say(path)(JSON.stringify(input)), seek: say("seek"), view: say("view"), mine: () => [[{ title: "Settings", run: say("settings") }], [{ title: "Log out", run: say("quit") }]], nested: true, whole: true });
});
const titles = (where = "left") => sides.sidebar(where).rows.map(({ title }) => title);
const chosen = () => { const { rows, chosen: at } = sides.sidebar("left"); return rows[at]?.title; };

test("the views of the center are links over the search, and the person is the last row", () => {
  expect(titles()).toEqual(["Board", "Wiki", "Go to or create…", "#sales", "#zoo", "@ana", "@guri", "emilia"]);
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

test("the arrows go through the links, the search and the person, and Enter opens each one", () => {
  sides.enter("left");
  expect(chosen()).toBe("#zoo");
  for (const key of ["up", "up", "up"]) sides.press(key);
  expect(chosen()).toBe("Wiki");
  sides.press(" ");
  expect([did.join(), sides.isOpen()]).toEqual(["view GET /wiki", true]);
  sides.press("down");
  sides.press("enter");
  expect([did.at(-1), sides.isOpen()]).toEqual(["seek ", false]);

  sides.enter("left", null, "me");
  expect(sides.press("m")).toBe(false); // nothing moves it, so it is for the text
  sides.enter("left", null, "me");
  sides.press("enter");
  expect(sides.question().items.map(({ title }) => title)).toEqual(["Settings", "Log out"]);
  sides.press("down");
  sides.press("enter");
  expect([did.at(-1), sides.isOpen()]).toEqual(["quit", true]);
});

test("a click does the same, and the keys stay in the text", () => {
  sides.click("left", "link GET /board");
  sides.click("left", "search");
  expect(did).toEqual(["view GET /board", "seek "]);
  sides.click("left", "me");
  sides.pick(0);
  expect([did.at(-1), sides.isOpen()]).toEqual(["settings", false]);
  sides.click("left", "me");
  sides.press("escape");
  expect(sides.isOpen()).toBe(false);
});
