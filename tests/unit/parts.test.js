/** The sidebars with the parts where the person puts them: what each one shows, and what the keys do with it. */
import { beforeEach, expect, test } from "bun:test";
import { arranged, changed, sidePartsOf } from "../../src/arrangement.js";
import { createSidebars } from "../../src/sidebar.js";

const VIEWS = [{ path: "GET /board", title: "Board", kind: "board", place: "center", short: "GET /board/short" }, { path: "GET /wiki", title: "Wiki", place: "center", kind: "pages", channel: "wiki", paths: { delete: "DELETE /wiki/pages" } }, { path: "GET /notes", title: "Notes" }];
const LISTS = {
  "GET /board/short": { loaded: true, items: [{ id: 1, title: "To do", count: 4, actions: [] }] },
  "GET /notes": { loaded: true, items: [{ id: 1, title: "a note", actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: 1 } }] }] },
  "GET /wiki": { loaded: true, items: [], pages: [{ channel: 7, title: "Home" }, { channel: 4, title: "Trip" }] },
};
let views, lists, app, sides, did, told, me, asked, answers;

beforeEach(() => {
  [views, lists] = [VIEWS, { ...LISTS }];
  [did, told, asked] = [[], [], []];
  me = { name: "emilia", sidebars: { favorites: [6, 4] } };
  answers = true;
  const places = [{ id: 1, name: "#sales" }, { id: 2, name: "#sales/may" }, { id: 3, name: "#wiki" }, { id: 4, name: "#wiki/trip" }, { id: 5, name: "#zoo" }, { id: 6, name: "@guri" }, { id: 7, name: "#wiki/home" }].map((one) => ({ usual: "all", ...one }));
  const fresh = new Set();
  app = {
    state: { channel: 5, person: "emilia" }, now: Date.now, can: () => true, fresh, known: places, views: () => views, view: (path, ask) => { if (ask) asked.push(path); return lists[path] ?? { items: [], loaded: true }; }, me: () => me, agents: () => [{ name: "emilia", model: null }, { name: "guri", model: "one" }],
    places: () => places, placeName: (id) => places.find((one) => one.id === id)?.name ?? "", titleOf: String, work() {}, unseen: (id) => Number(fresh.has(id)), notifies: (id) => fresh.has(id), hasFailed: () => false, master: () => "m", refresh() {}, hosts: () => [],
  };
  const say = (what) => (...given) => { did.push([what, ...given].join(" ")); };
  /** As the gateway does it, and its answer comes after what it tells the screens. */
  const edit = async (path, input) => {
    did.push(`${path} ${JSON.stringify(input)}`);
    if (!answers) return undefined;
    if (path === "PATCH /sidebars" && input.part) me = { ...me, sidebars: { ...me.sidebars, places: changed(arranged(me.sidebars.places, sidePartsOf(views)), input) } };
    if (path === "PUT /sidebars") me = { ...me, sidebars: { ...me.sidebars, places: input.places } };
    return {};
  };
  sides = createSidebars({
    app, edit, go: (id) => { app.state.channel = id; did.push(`go ${id}`); }, view: say("view"), told: (one) => told.push(one), resize: say("resize"), shortcuts: { hintsOf: () => [] },
    mine: () => [[{ title: "Log out", run() {} }]],
  });
});
const titles = (where = "left") => sides.sidebar(where, true).rows.map(({ title }) => title);
const heads = (where) => sides.sidebar(where).groups.map((group) => group.heads.map(({ title }) => title).join("+")).join(" ");
const chosen = (where = "left") => { const { rows, chosen: at } = sides.sidebar(where); return rows[at]?.title; };
const run = (where, id, title) => (sides.options(where, id).flat().find((one) => one.title === title) ?? sides.parts.options(id.slice("part ".length)).flat().find((one) => one.title === title)).run(); // a part without a title has no row of its own

test("each part has its title and what it lists, and only what can be seen is asked for", () => {
  expect(titles()).toEqual(["Board", "Wiki", "Notes", "Favorites", "guri", "Trip", "Channels", "#sales", "#zoo", "Direct messages", "emilia"]);
  expect(titles("right")).toEqual(["Whose work"]); // alone in its sidebar, without a title
  expect(asked).toEqual([]);
  const before = titles();
  for (const path of ["GET /notes", "GET /wiki", "GET /wiki", "GET /board"]) sides.click("left", `part ${path}`);
  expect([did, titles(), asked]).toEqual([["view GET /notes", "view GET /wiki", "view GET /wiki", "view GET /board"], before, []]);
});

test("below the pages are the lists of the view, which open them and have their options", () => {
  lists["GET /wiki"] = { ...lists["GET /wiki"], lists: [{ title: "Opened lately", rows: [{ channel: 4, title: "Trip", text: "" }] }, { title: "Archived", folds: true, rows: [{ channel: 4, title: "Trip" }] }] };
  me = { ...me, sidebars: { favorites: [] } };
  run("left", "part GET /wiki", "To the right sidebar");
  const rows = () => sides.sidebar("right", true).rows.map(({ title }) => title).slice(titles("right").indexOf("Wiki"));
  expect(rows()).toEqual(["Wiki", "Home", "Trip", "Opened lately", "Trip", "Archived"]);
  sides.click("right", "/Archived of GET /wiki");
  sides.click("right", "/Opened lately of GET /wiki");
  expect(rows()).toEqual(["Wiki", "Home", "Trip", "Opened lately", "Archived", "Trip"]);
  sides.click("right", "Archived 4 of GET /wiki");
  expect(did.at(-1)).toBe("go 4");
  expect(sides.options("right", "Archived 4 of GET /wiki").flat().map(({ title }) => title)).toEqual(sides.options(undefined, 4).flat().map(({ title }) => title));
});

test("a page is deleted only after its confirmation, which says what goes up, and what is open then is the wiki", async () => {
  const wanted = [];
  sides = createSidebars({ app, edit: async (path, input) => { did.push(`${path} ${JSON.stringify(input)}`); return {}; }, go: (id) => did.push(`go ${id}`), view: (path) => did.push(`view ${path}`), sure: (one) => wanted.push(one), mine: () => [] });
  app.places().push({ id: 8, name: "#wiki/trip/hotels", usual: "all" }, { id: 9, name: "#wiki/trip/hotels/rome", usual: "all" });
  const last = (id) => sides.options(undefined, id).flat().at(-1);
  expect([last(4).title, last(1).title]).toEqual(["Delete", expect.not.stringMatching("Delete")]);
  app.state.channel = 4;
  for (const id of [4, 9]) last(id).run();
  expect(wanted.map(({ confirm }) => confirm)).toEqual(["Delete Trip? Its text and all its versions go, and cannot be brought back. The page inside it goes one level up", "Delete Rome? Its text and all its versions go, and cannot be brought back"]);
  expect(did).toEqual([]);
  wanted[0].run();
  await Bun.sleep(0);
  expect(did).toEqual(['DELETE /wiki/pages {"channel":4}', "go null", "view GET /wiki"]);
  app.can = () => false;
  expect(sides.options(undefined, 4).flat().map(({ title }) => title)).not.toContain("Delete");
});

test("a view is never a tab, and a tab comes to the front unfolded", () => {
  const ways = (id) => sides.options("left", id).flat().map(({ title }) => title).filter((title) => title.startsWith("Together"));
  expect(["part GET /board", "part GET /notes", "part favorites", "part channels"].map(ways)).toEqual([[], [], ["Together with Channels"], ["Together with Favorites"]]);
  sides.click("left", "part direct");
  run("left", "part direct", "Together with Channels");
  sides.click("left", "part direct");
  expect(titles().slice(-3)).toEqual(["Channels", "Direct messages", "emilia"]);
  sides.click("left", "part channels");
  expect(titles().slice(-5)).toEqual(["Channels", "Direct messages", "#sales", "#zoo", "emilia"]);
});

test("a favorite is only in Favorites, also in the other sidebar, and in its part when it is taken out or Favorites is hidden", async () => {
  const current = () => { const { rows, current: at } = sides.sidebar("left"); return rows[at].id; };
  sides.click("left", "favorite 6");
  expect([did.at(-1), current()]).toEqual(["go 6", "favorite 6"]);
  const where = () => ["left", "right"].flatMap((side) => sides.sidebar(side).rows.filter((row) => [row.id, row.channel].includes(6)).map(({ id }) => [side, id]));
  expect(where()).toEqual([["left", "favorite 6"]]);
  run("left", "part favorites", "To the right sidebar");
  expect(where()).toEqual([["right", "favorite 6"]]);
  run("right", "part favorites", "Hide");
  expect(where()).toEqual([["left", 6]]);
  await Bun.sleep(0);
  me = { ...me, sidebars: { favorites: [6, 4] } };
  run("left", "favorite 6", "Remove from favorites");
  run("left", 1, "Add to favorites");
  expect(did.slice(-2)).toEqual(['PATCH /favorites {"favorite":6,"out":true}', 'PATCH /favorites {"favorite":1,"out":false}']);
  sides.click("left", "favorite 4", { index: titles().indexOf("Favorites") + 1 });
  expect(did.at(-1)).toBe('PATCH /favorites {"favorite":4,"before":6}');
});

test("Wiki and one of its pages can be favorites, and a row without a conversation of its own cannot", () => {
  const { moving, parts } = sides;
  me = { ...me, sidebars: { favorites: [6], places: changed(arranged(undefined, sidePartsOf(views)), { part: "GET /wiki", side: "left", before: "direct" }) } };
  const { rows } = sides.sidebar("left");
  const row = (id) => rows.find((one) => one.id === id);
  expect([4, 1, "favorite 6", "part GET /wiki", "part GET /board", "me"].map((id) => moving.canTake(row(id)))).toEqual([true, true, true, false, false, false]);
  moving.take(row(4));
  expect([moving.over(), moving.over()]).toEqual([true, false]);
  moving.leave({ before: 6 });
  expect([did.at(-1), told.at(-1).text]).toEqual(['PATCH /favorites {"favorite":4,"before":6}', "Trip is in your favorites"]);
  parts.take("GET /wiki");
  const { seen } = parts.carried();
  const rest = seen.left.filter((ids) => !ids.includes("GET /wiki"));
  parts.aim({ side: "left", i: rest.findIndex((ids) => ids.includes("favorites")), join: true });
  parts.leave();
  expect(did.at(-1)).toBe('PATCH /favorites {"favorite":3,"before":null}');
  expect(heads("left")).toBe("Board Notes Favorites Channels Wiki Direct messages");
  me = { ...me, sidebars: { ...me.sidebars, favorites: [6, 3] } };
  expect(heads("left").split(" ").slice(0, 3)).toEqual(["Board", "Notes", "Favorites"]);
  sides.click("left", "favorite 3");
  expect([did.at(-1), titles().slice(3, 7)]).toEqual(["go 3", ["guri", "Wiki", "Channels", "#sales"]]);
  moving.take(sides.sidebar("left").rows.find(({ id }) => id === "favorite 3"));
  moving.leave();
  expect(did.at(-1)).toBe("go 3");
  moving.take(sides.sidebar("left").rows.find(({ id }) => id === "favorite 3"));
  moving.leave({ out: true });
  expect(did.at(-1)).toBe('PATCH /favorites {"favorite":3,"out":true}');
  me = { ...me, sidebars: { ...me.sidebars, favorites: [6] } };
  expect(heads("left")).toBe("Board Notes Favorites Channels Wiki Direct messages");
});

test("Space takes a part, the arrows go through every spot, and Escape leaves it where it was", () => {
  sides.enter("left", "part direct");
  sides.press(" ");
  expect(sides.sidebar("left")).toMatchObject({ held: true, carried: "direct", says: "Direct messages is taken. Up and Down move it, Left and Right change the sidebar, Enter leaves it, Escape cancels." });
  sides.press("up");
  expect([heads("left").endsWith("Channels+Direct messages"), sides.sidebar("left").says, did]).toEqual([true, "together with Channels", []]);
  sides.press("right");
  expect([sides.where(), heads("right"), chosen("right")]).toEqual(["right", "Direct messages Activity", "Direct messages"]);
  sides.press("escape");
  expect([sides.where(), sides.sidebar("left").says, did, chosen()]).toEqual(["left", "Cancelled", [], "Direct messages"]);
  sides.press("m");
  sides.press("right");
  sides.press("enter");
  expect([did, told[0].text, chosen("right")]).toEqual([['PATCH /sidebars {"part":"direct","side":"right","before":"agents"}'], "Direct messages: above Activity in the right sidebar", "Direct messages"]);
  sides.press(" ");
  sides.close();
  expect(sides.parts.carried()).toBeUndefined();
});

test("Undo puts all as it was, or only that part if another screen changed the rest since then", async () => {
  run("left", "part favorites", "Hide");
  await Bun.sleep(0);
  told[0].undo();
  expect(did.at(-1)).toStartWith("PUT /sidebars");
  await Bun.sleep(0);
  run("left", "part favorites", "Hide");
  await Bun.sleep(0);
  me = { ...me, sidebars: { ...me.sidebars, places: changed(me.sidebars.places, { part: "direct", side: "right", before: null }) } };
  told[1].undo();
  await Bun.sleep(0);
  expect([heads("left"), heads("right")]).toEqual(["Board Wiki Notes Favorites Channels", "Activity Direct messages"]);
});

test("what another screen or a plugin that goes off changes in the middle neither breaks what is carried nor its Undo", async () => {
  run("left", "part direct", "Together with Channels");
  await Bun.sleep(0);
  run("left", "part direct", "To the right sidebar");
  await Bun.sleep(0);
  me = { ...me, sidebars: { ...me.sidebars, places: changed(me.sidebars.places, { part: "agents", side: "left", before: null }) } };
  me = { ...me, sidebars: { ...me.sidebars, places: changed(me.sidebars.places, { part: "channels", side: "hidden", before: null }) } };
  const before = did.length;
  told[1].undo();
  expect(did.length).toBe(before); // the one that it was with is hidden
  run("left", "part GET /board", "Show Channels");
  await Bun.sleep(0);
  sides.enter("left", "part agents");
  sides.press(" ");
  sides.press("up");
  expect(sides.sidebar("left").says).toBe("together with Favorites");
  me = { ...me, sidebars: { ...me.sidebars, places: changed(me.sidebars.places, { part: "favorites", side: "hidden", before: null }) } };
  const sent = did.length;
  sides.press("enter");
  expect([did.length, heads("left").includes("Activity")]).toEqual([sent, true]); // it stays where it was, and is not hidden with them
  sides.enter("left", "part channels");
  sides.press(" ");
  sides.press("up");
  views = [];
  expect([sides.sidebar("left").carried, sides.press("enter")]).toEqual(["channels", true]);
  views = VIEWS;
  sides.enter("left", "part GET /board");
  sides.press(" ");
  views = [];
  expect(sides.sidebar("left")).toMatchObject({ held: false, carried: undefined });
  expect(sides.press("down")).toBe(true);
});

test("Undo leaves the parts of a plugin that is off where they were", async () => {
  me.sidebars.places = { left: [["GET /off", "channels"], ["direct"]], right: [["agents"]], hidden: [], links: [] };
  run("left", "part direct", "Hide");
  await Bun.sleep(0);
  told[0].undo();
  expect(JSON.parse(did.at(-1).slice("PUT /sidebars ".length)).places.left).toContainEqual(["GET /off"]);
});

test("what the gateway refuses goes back, and what is new in a part that is folded is a mark in its title", async () => {
  answers = false;
  run("left", "part channels", "To the right sidebar");
  expect(heads("right")).toBe("Activity Channels");
  await Bun.sleep(0);
  expect(heads("right")).toBe("Activity");
  answers = true;
  app.fresh.add(5);
  const mark = () => sides.sidebar("left").rows.find(({ id }) => id === "part channels").news;
  expect([mark(), sides.calls()]).toEqual([false, { left: true, right: false }]);
  sides.click("left", "part channels");
  expect(mark()).toBe(true);
});

test("Right goes from a title to what it has, and only Left folds it", async () => {
  sides.enter("left", "part channels");
  sides.press("right");
  expect([chosen(), sides.hints().part]).toEqual(["#sales", "Channels"]);
  sides.press("left");
  sides.press("left");
  sides.press("right");
  expect(did).toHaveLength(1); // the second one waits until the gateway did the first one
  await Bun.sleep(0);
  expect(did.map((one) => one.split(" ").at(-1))).toEqual(['{"part":"channels","folded":true}', '{"part":"channels","folded":false}']);
  sides.enter("right", "whose work");
  sides.press("enter");
  sides.press("ctrl+o");
  expect([sides.question().items.map(({ title }) => title).includes("To the left sidebar"), did.length]).toEqual([true, 2]);
});

test("the keys choose what goes in a sidebar without anything, and Escape gives them up", () => {
  run("right", "part agents", "Hide");
  sides.enter("right");
  expect(sides.question()).toMatchObject({ items: [{ title: "Show Activity" }, { title: "Put all as at first" }], chosen: 0 });
  sides.press("escape");
  expect(sides.isOpen()).toBe(false);
  sides.enter("right");
  sides.press("enter");
  expect([heads("right"), chosen("right"), sides.where()]).toEqual(["Activity", "Whose work", "right"]);
});

test("a channel that gets another name is seen, wherever its part is", () => {
  const field = (where) => sides.sidebar(where).groups.flatMap(({ front, folded, rows }) => rows.some(({ naming }) => naming) ? [`${front} ${folded}`] : []).join();
  const asks = () => { sides.menu(undefined, 5); sides.pick(sides.question().items.findIndex(({ title }) => title === "Rename")); return [sides.where(), field(sides.where()), sides.naming()?.start]; };
  sides.click("left", "part channels");
  expect(asks()).toEqual(["left", "channels false", "zoo"]);
  sides.close();
  run("left", "part channels", "To the right sidebar");
  run("right", "part channels", "Move up");
  run("right", "part channels", "Together with Activity");
  sides.click("right", "part agents");
  expect(asks()).toEqual(["right", "channels false", "zoo"]);
  sides.close();
  expect(sides.sidebar("right").groups[0].front).toBe("agents");
  for (const where of ["left", "right"]) for (const { ids } of sides.sidebar(where).groups) for (const id of ids) run(where, `part ${id}`, "Hide");
  expect(asks()).toEqual(["left", "channels false", "zoo"]);
  sides.leaveName();
  expect(sides.sidebar("left").groups).toEqual([]);
});

test("+ and - on a title that is unfolded ask for more or fewer rows", () => {
  sides.enter("left", "part channels");
  expect(sides.hints().ways).toContainEqual({ text: "+ - more or fewer rows" });
  sides.press("+");
  sides.press("-");
  sides.press("left");
  sides.press("+");
  expect(did.filter((one) => one.startsWith("resize"))).toEqual(["resize channels 1", "resize channels -1"]);
  expect(sides.isOpen()).toBe(true);
});

test("the options of the conversation on the screen are of no side", () => {
  sides.menu(undefined, 5);
  expect([sides.hints().part, sides.question().items[0].title]).toEqual(["Options", "Open"]);
});

test("a sidebar can be left without anything, and then it offers what is hidden", () => {
  run("right", "part agents", "Hide");
  expect([sides.sidebar("right").rows, sides.parts.door("right").flat().map(({ title }) => title)]).toEqual([[], ["Show Activity", "Put all as at first"]]);
  expect(sides.options("left", "me").flat().map(({ title }) => title)).toEqual(["Log out"]);
});

test("a part that is alone in its sidebar has no title and is not folded, and its first line has its menu", async () => {
  const right = () => sides.sidebar("right").groups.map(({ bare, folded }) => [bare, folded]);
  run("right", "part agents", "To the left sidebar");
  await Bun.sleep(0);
  run("left", "part channels", "To the right sidebar");
  await Bun.sleep(0);
  expect([right(), titles("right")]).toEqual([[[true, false]], ["#sales", "#zoo"]]);
  expect(sides.options("right", sides.sidebar("right").rows[0].id).flat().map(({ title }) => title)).toContain("To the left sidebar");
  run("left", "part agents", "To the right sidebar");
  await Bun.sleep(0);
  expect([right().map(([bare]) => bare), titles("right")[0]]).toEqual([[false, false], "Channels"]);
});

test("a part is a link among the links and a list out of them, and never in two places", async () => {
  const groupsOf = (id) => ["left", "right"].flatMap((where) => sides.sidebar(where, true).groups).filter(({ front }) => front === id);
  const form = (id) => groupsOf(id).map(({ titled, rows, heads: [{ folded, says }] }) => [titled, rows.length, folded, says]);
  for (const id of ["GET /wiki", "GET /notes", "GET /board"]) {
    expect(form(id)).toEqual([[false, 0, undefined, "opens it"]]);
    run("left", `part ${id}`, "To the right sidebar");
    await Bun.sleep(0);
    expect(form(id)).toEqual([[true, groupsOf(id)[0].rows.length, false, "folds it"]]);
    expect(groupsOf(id)[0].rows[0].depth).toBe(0);
    sides.parts.put(id, { side: "left", i: 0 });
    await Bun.sleep(0);
    expect(form(id)).toEqual([[false, 0, undefined, "opens it"]]);
  }
});

test("a list among the links is a row that opens it in the center, with what it has in the column", () => {
  const lists = { favorites: ["guri", "Trip"], channels: ["#sales", "#zoo"] };
  const links = VIEWS.map(({ path }) => path);
  for (const [id, wanted] of Object.entries(lists)) {
    me = { ...me, sidebars: { ...me.sidebars, places: { left: [[id], ...links.map((path) => [path])], links: [id, ...links] } } };
    const seen = () => { const { titled, bare, rows, heads: [{ folded, says }] } = sides.sidebar("left").groups.find(({ front }) => front === id); return [titled, bare, folded, says, rows.map(({ title, depth }) => [title, depth])]; };
    sides.click("left", `part ${id}`);
    expect([seen(), did.at(-1)]).toEqual([[false, false, undefined, "opens it", []], `view ${id}`]);
    app.state.center = { path: id };
    const { rows, current } = sides.sidebar("left");
    expect([rows[current].of, sides.column(), titles("column")]).toMatchObject([id, { id, isBeside: true, hasRows: true }, wanted]);
    app.state.center = undefined;
  }
  me.sidebars = { favorites: [], places: { left: [["favorites"]], links: ["favorites"] } };
  app.state.center = { path: "favorites" };
  expect(sides.column()).toBeUndefined();
  sides.moving.take({ id: 1, name: "#sales" });
  expect(sides.column()).toMatchObject({ id: "favorites", hasRows: false });
});

test("the column has the places around what is open, and a list of a side has none", () => {
  const seen = () => { const { rows, current } = sides.sidebar("column"); return [sides.column()?.title, rows.map(({ title }) => title).join(), rows[current]?.title]; };
  const none = [undefined, "", undefined];
  expect(seen()).toEqual(none); // Channels is a list of the left
  app.state.channel = 4;
  expect(seen()).toEqual(["Wiki", "Home,Trip", "Trip"]); // also the pages that are a favorite
  run("left", "part GET /wiki", "To the right sidebar");
  expect(seen()).toEqual(none);
  app.state.channel = 2;
  const views = VIEWS.map(({ path }) => path);
  me.sidebars.places = { left: [["channels"], ...views.map((path) => [path])], links: ["channels", ...views] };
  sides = createSidebars({ app, edit() {}, view() {}, mine: () => [] });
  expect(seen()).toEqual(["Channels", "#sales,may,#zoo", "may"]);
  app.state.hidesColumn = true;
  expect(sides.column().isBeside).toBe(false);
  sides.enter("column");
  expect([sides.column().isBeside, chosen("column")]).toEqual([true, "may"]); // the keys show it
  sides.press("left");
  expect(chosen("column")).toBe("#sales");
  sides.press("left");
  sides.press("left");
  expect(sides.where()).toBe("left");
  Object.assign(app.state, { hidesColumn: false, isNarrow: true });
  expect(sides.column().isBeside).toBe(false);
});

test("any list of a plugin has in the column its conversations and its folders, and the rest stays in the center", () => {
  const folder = (id, title, parent) => ({ id, title, parent, actions: [{ title: "show what is inside", folds: true }] });
  views = [{ path: "GET /things", title: "Things", channel: "zoo" }];
  lists["GET /things"] = { loaded: true, items: [folder("a", "first"), folder("b", "second", "a"), { id: "c", title: "a file", parent: "b", actions: [{ title: "open", path: "x" }] }, { id: "d", title: "talk", beside: { channel: 5 }, actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: 5 } }] }, { id: "e", title: "away", actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: 1 } }] }] };
  const opened = [];
  sides = createSidebars({ app, edit() {}, view() {}, openRow: (path, { id }) => opened.push(`${path} ${id}`), mine: () => [] });
  app.state.center = { path: "GET /things", inside: "b" };
  expect(titles("column")).toEqual(["first", "second", "talk"]);
  for (const id of ["a", "d"]) sides.click("column", `GET /things ${id}`);
  expect(opened).toEqual(["GET /things a", "GET /things d"]);
  lists["GET /things"] = { loaded: true, items: [{ id: "f", title: "only text", actions: [] }] };
  expect(sides.column()).toBe(undefined);
});

test("where the links end, the menu and the keys give one form and then the other, and no part goes with a link", async () => {
  const wiki = () => { const { left, links } = sides.parts.places(); return [left.findIndex(([id]) => id === "GET /notes"), links.includes("GET /notes")]; };
  run("left", "part GET /notes", "Move down");
  await Bun.sleep(0);
  expect(wiki()).toEqual([2, false]);
  run("left", "part GET /notes", "Move up");
  await Bun.sleep(0);
  expect(wiki()).toEqual([2, true]);
  sides.parts.take("GET /notes");
  expect(sides.parts.step("down")).toBe("above Favorites in the left sidebar");
  expect(sides.parts.step("up")).toBe("the last link of the left sidebar");
  sides.parts.leave(true);
  run("left", "part favorites", "Move up");
  await Bun.sleep(0);
  expect(sides.parts.options("channels").flat().map(({ title }) => title)).not.toContain("Together with Favorites");
});

test("a new page is asked for from both forms, and its field is in the tree and never under a link", () => {
  const wiki = (where) => sides.sidebar(where, true).groups.find(({ front }) => front === "GET /wiki");
  const add = (where) => sides.options(where, "part GET /wiki").flat().filter(({ title }) => title === "New page").length;
  expect(add("left")).toBe(1);
  app.state.channel = 4;
  run("left", "part GET /wiki", "New page");
  expect(wiki("left").rows).toEqual([]);
  expect(sides.sidebar("column").rows.at(-1).naming).toBe(sides.naming());
  sides.leaveName();
  run("left", "part GET /wiki", "To the right sidebar");
  expect(add("right")).toBe(1);
  run("right", 7, "New page inside");
  expect(sides.sidebar("right", true).rows.map(({ title, naming, depth }) => naming ? `${naming.hint} ${depth}` : title).slice(-2)).toEqual(["Home", "name of the page 1"]);
});

test("Favorites does not count for the menu or the keys while it is empty and not seen", async () => {
  me = { name: "emilia", sidebars: { favorites: [] } };
  const all = "Board Wiki Notes Channels Direct messages";
  const titled = () => sides.sidebar("left").groups.filter((group) => group.titled).map(({ front }) => front);
  expect(sides.parts.options("channels").flat().map(({ title }) => title)).not.toContain("Together with Favorites");
  for (const [part, title, lists] of [["channels", "Move up", ["direct"]], ["channels", "Move down", ["channels", "direct"]], ["GET /notes", "Move down", ["GET /notes", "channels", "direct"]]]) {
    run("left", `part ${part}`, title);
    await Bun.sleep(0);
    expect([title, heads("left"), titled()]).toEqual([title, all, lists]);
  }
  sides.parts.take("channels");
  expect(heads("left")).toBe(all);
  expect(sides.parts.step("up")).toBe("above Notes in the left sidebar");
  sides.parts.leave(true);
  me = { name: "emilia", sidebars: { favorites: [] } };
  sides.parts.take("GET /wiki"); // it can be a favorite
  expect(heads("left")).toContain("Favorites");
  while (sides.parts.step("down") !== "above Favorites in the left sidebar");
  sides.parts.leave();
  await Bun.sleep(0);
  expect([heads("left"), titled()]).toEqual(["Board Notes Wiki Channels Direct messages", ["GET /wiki", "channels", "direct"]]);
});

const hidden = VIEWS.slice(1).map(({ path }) => [path]);
test.each([
  ["between two lists", { left: [["GET /board"], ["channels"], ["favorites"], ["direct"]], right: [["agents"]], links: ["GET /board"] }, ["Board Channels Direct messages", ""], ["Board Channels Favorites Direct messages", ""]],
  ["at the end", { left: [["GET /board"], ["channels"], ["direct"], ["favorites"]], right: [["agents"]], links: ["GET /board"] }, ["Board Channels Direct messages", ""], ["Board Channels Direct messages Favorites", ""]],
  ["alone in the other sidebar", { left: [["GET /board"], ["channels"], ["direct"], ["agents"]], right: [["favorites"]], links: ["GET /board"] }, ["Board Channels Direct messages Activity", ""], ["Board Channels Direct messages Activity", "Favorites"]],
  ["as a tab in front", { left: [["GET /board"], ["favorites", "channels"], ["direct"]], right: [["agents"]], links: ["GET /board"], on: ["favorites"] }, ["Board Channels Direct messages", ""], ["Board Favorites+Channels Direct messages", ""]],
  ["as a link", { left: [["GET /board"], ["favorites"], ["channels"], ["direct"]], right: [["agents"]], links: ["GET /board", "favorites"] }, ["Board Channels Direct messages", ""], ["Board Favorites Channels Direct messages", ""]],
])("Favorites is not seen while it is empty %s, and comes back there for what can be one", async (_, places, without, wanted) => {
  me = { name: "emilia", sidebars: { favorites: [], places: { ...places, hidden } } };
  const seen = () => ["left", "right"].map((where) => sides.sidebar(where).groups.map((group) => group.heads.map(({ title }) => title).join("+")).join(" ").replace(/^Activity$/, ""));
  const front = () => sides.sidebar("left").groups.find(({ ids }) => ids.includes("channels")).front;
  expect([seen(), sides.isBare("right")]).toEqual([without, places.right.flat().includes("favorites")]);
  sides.moving.take(sides.sidebar("left").rows.find(({ id }) => id === 1));
  expect([seen(), front()]).toEqual([wanted, "channels"]);
  sides.moving.leave();
  expect(seen()).toEqual(without);
  me = { ...me, sidebars: { ...me.sidebars, favorites: [6] } };
  expect(seen()).toEqual(wanted);
  sides.parts.take("favorites");
  me = { ...me, sidebars: { ...me.sidebars, favorites: [] } };
  expect([sides.parts.carried(), seen(), sides.parts.options("favorites").flat()]).toEqual([undefined, without, expect.not.arrayContaining([expect.objectContaining({ part: "favorites" })])]);
  run("left", "part direct", "Move up");
  await Bun.sleep(0);
  expect(did.at(-1)).toContain('"part":"direct"');
  expect(["left", "right"].flatMap((where) => me.sidebars.places[where]).flat()).toContain("favorites");
});

test("a choice of the menu of Favorites is done also if another screen emptied it meanwhile", async () => {
  const move = sides.parts.options("favorites").flat().find(({ title }) => title === "To the right sidebar");
  me = { ...me, sidebars: { ...me.sidebars, favorites: [] } };
  move.run();
  await Bun.sleep(0);
  expect(me.sidebars.places.right.flat()).toContain("favorites");
  told.at(-1).undo();
  await Bun.sleep(0);
  expect(arranged(me.sidebars.places, sidePartsOf(views)).left.flat()).toContain("favorites");
});

test("a title says that there is something new unless one of its rows says it", () => {
  const isNewAt = (id) => sides.sidebar("left", true).rows.find(({ of }) => of === id).news;
  me = { name: "emilia", sidebars: { favorites: [], places: { left: [["channels"], ["direct"], ["GET /board"]], links: [], folded: { "GET /board": false } } } };
  views = VIEWS.map((one) => one.path === "GET /board" ? { ...one, channel: "board" } : one);
  app.known.push({ id: 9, name: "#board", usual: "all" });
  app.fresh.add(9);
  app.fresh.add(1);
  expect([isNewAt("GET /board"), isNewAt("channels")]).toEqual([true, false]);
});

test("a part without rows keeps its title, and Left and the hints of a part without one say nothing of a title", async () => {
  app.known.splice(app.known.findIndex(({ id }) => id === 6), 1);
  me.sidebars.favorites = [];
  me.sidebars.places = { left: [["channels"]], links: [], right: [["direct"]], hidden: [["agents"], ["favorites"], ...VIEWS.map(({ path }) => [path])] };
  expect([heads("right"), titles("right")]).toEqual(["Direct messages", ["Direct messages"]]);
  expect(sides.options("right", "part direct").flat().map(({ title }) => title)).toContain("To the left sidebar");
  const { id } = sides.sidebar("left").rows.find(({ title }) => title === "#sales");
  sides.enter("left", id);
  sides.press("left");
  expect([sides.sidebar("left").groups[0].bare, sides.sidebar("left").rows[sides.sidebar("left").chosen].id]).toEqual([true, id]);
});

test("a row of any view is a favorite as a channel is: it is asked for, opens the same as where it is, and is not seen when it is gone", () => {
  const FOLDER = { id: "folder 2", title: "invoices", name: "invoices", icon: "folder", actions: [{ title: "show what is inside", folds: true }, { title: "rename", key: "r", path: "PATCH /folders" }] };
  const NOTE = LISTS["GET /notes"].items[0];
  const favorites = () => sides.sidebar("left").groups.find(({ front }) => front === "favorites")?.rows.map(({ title }) => title);
  me = { name: "emilia", sidebars: { favorites: [6, "GET /notes 1"], places: changed(arranged(undefined, sidePartsOf(views)), { part: "GET /notes", side: "left", before: "channels" }) } };
  views = VIEWS.map((one) => one.path === "GET /notes" ? { ...one, short: "GET /notes/short" } : one);
  lists["GET /notes/short"] = lists["GET /notes"] = { loaded: true, items: [NOTE, FOLDER, { id: "none", title: "nothing to open", actions: [] }] };
  expect(favorites()).toEqual(["guri", "a note"]);
  const own = (id) => sides.sidebar("left", true).rows.find((row) => row.id === `GET /notes ${id}`);
  expect([1, "folder 2"].map((id) => sides.moving.canTake(own(id)))).toEqual([true, true]);
  expect(sides.options("left", "GET /notes 1").flat().map(({ title }) => title)).toContain("Remove from favorites");
  run("left", "GET /notes folder 2", "Add to favorites");
  expect(did.at(-1)).toBe('PATCH /favorites {"favorite":"GET /notes folder 2","out":false}');
  sides.moving.take(own("folder 2"));
  sides.moving.leave({ before: "GET /notes 1" });
  expect([did.at(-1), told.at(-1).text]).toEqual(['PATCH /favorites {"favorite":"GET /notes folder 2","before":"GET /notes 1"}', "invoices is in your favorites"]);
  sides.click("left", "favorite GET /notes 1");
  expect(did.at(-1)).toBe('GET /channels/:channel {"channel":1}');
  me = { name: "emilia", sidebars: { favorites: ["GET /notes 1"] } };
  asked.length = 0;
  expect([favorites(), asked.includes("GET /notes")]).toEqual([["a note"], true]);
  lists["GET /notes"] = { loaded: true, items: [] };
  expect(favorites()).toBeUndefined();
});
