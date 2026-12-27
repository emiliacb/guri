import { expect, test } from "bun:test";
import { readView, titleOf } from "../../src/view.js";

test("the rows of a view go in one list, with a key for each action, and what is wrong is said", () => {
  const { title, items } = readView({ title: " a\nb ", rows: [{ id: 1, title: "one", inside: [{ id: 2, title: "two" }], actions: [{ title: "x", path: "a/b" }, { title: "y", path: "a/c", key: "long" }] }] });
  expect(title).toBe("a b");
  expect(items.map(({ id, parent }) => [id, parent])).toEqual([[1, undefined], [2, 1]]);
  expect(items[0].actions.map(({ key }) => key)).toEqual(["1", "2"]);
  expect(readView({ rows: [{ id: 1, title: "a", count: 3 }, { id: 2, title: "b", count: "3 <b>" }] }).items.map(({ count }) => count)).toEqual([3, undefined]);
  expect(readView(undefined).items).toEqual([]);
  expect(() => readView({ rows: "text" })).toThrow("have to be a list");
  expect(() => readView({ rows: [{ title: "no id" }] })).toThrow("needs an id and a title");
});

test("an action opens only an address of the web", () => {
  const { items } = readView({ rows: [{ id: 1, title: "one", actions: ["https://a.test/x", "file:///etc/passwd", "javascript:alert(1)"].map((open) => ({ title: "open", open })) }] });
  expect(items[0].actions.map(({ open }) => open)).toEqual(["https://a.test/x", undefined, undefined]);
});

test("a board has its cards in columns, and an empty column stays", () => {
  const { kind, items, columns } = readView({ kind: "board", columns: [
    { title: "Needs\nattention", cards: [{ id: 31, title: "prices", text: "the\nplans", agent: "claude", mark: true, since: 5, actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: 31 } }] }] },
    { title: "Waiting" },
  ] });
  expect([kind, items, columns.map(({ title, cards }) => [title, cards.length])]).toEqual(["board", [], [["Needs attention", 1], ["Waiting", 0]]]);
  expect(columns[0].cards[0]).toMatchObject({ title: "prices", text: "the plans", note: "", agent: "claude", mark: true, live: false, needs: false, actions: [{ key: "1", input: { channel: 31 } }] });
  expect(readView({ kind: "board", columns: [{ title: "a", cards: [{ id: 1, title: "b", note: "Waiting until", at: new Date(2040, 0, 31, 9, 5).getTime() }] }] }).columns[0].cards[0].note).toMatch(/^Waiting until 31 Jan.* 09:05$/);
  expect(() => readView({ kind: "board", columns: [{ title: "a", cards: [{ id: 1 }] }] })).toThrow("each card needs an id and a title");
});

test("a page is read by its title, and any other channel by its name", () => {
  const views = [{ kind: "pages", channel: "wiki" }, { channel: "routines" }];
  expect(["#wiki", "#wiki/lisbon trip/where to eat", "#wikis", "#routines/one", "@guri", ""].map((name) => titleOf(views, name))).toEqual(["Wiki", "Where to eat", "#wikis", "#routines/one", "@guri", ""]);
});

test("the tree of the pages is one list with the depth of each one, next to the page that is open", () => {
  const { pages, page } = readView({ kind: "pages", pages: [{ name: "Home", title: "Wiki", channel: 50, link: "wiki" }, { name: "trip", channel: 51, inside: [{ name: "Museums", channel: 52 }] }], page: { channel: 51, title: "Trip", body: { id: 1, text: "a" } } });
  expect(pages.map(({ name, title, link, depth }) => [name, title, link, depth])).toEqual([["Home", "Wiki", "wiki", 0], ["trip", "trip", "trip", 0], ["Museums", "Museums", "museums", 1]]);
  expect(page).toEqual({ channel: 51, title: "Trip", body: { id: 1, text: "a" }, chats: [], lists: [] });
  expect(readView({ kind: "pages" })).toMatchObject({ pages: [], page: undefined });
  expect(() => readView({ kind: "map" })).toThrow("no screen can show a view of the kind map");
});
