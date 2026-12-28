/** How the terminal draws its sidebars. */
import { expect, test } from "bun:test";
import { textOf } from "../../plugins/tui/hits.js";
import "../../src/plugins.js"; // guri/ui, for the plugin

const { sidebarRows } = await import("../../plugins/tui/sidebar.js");

const HEIGHT = 12;
const TITLES = ["To do", "Waiting", "Done", "Archived"];

/** Where each title is, by its line on the screen, with the parts of `open` unfolded. */
function titles(open, place, chosen = -1) {
  const rows = ["todo", "waiting", "done", "archived"].flatMap((part, i) => [
    { id: part, name: TITLES[i], title: TITLES[i], part, header: true, folded: !open.includes(part) },
    ...(open.includes(part) ? Array.from({ length: 6 }, (_, n) => ({ id: `${part}${n}`, name: "chat", title: `chat ${n}`, text: "said", part, agent: "guri" })) : []),
  ]);
  const head = { id: "part agents", of: "agents", title: "Agents", folded: false };
  const group = { ids: ["agents"], front: "agents", heads: [head], titled: true, folded: false, note: "", rows };
  const drawn = sidebarRows({ groups: [group], rows: [head, ...rows], current: -1, chosen: chosen < 0 ? -1 : chosen + 1, held: false }, "right", HEIGHT, 40, { small: {}, colorOf: () => undefined, place, rowsOf: () => undefined, adds: () => undefined, does: () => ({}), only() {}, seek() {}, grow() {}, home() {} }).map((row) => Bun.stripANSI(textOf(row)));
  expect(drawn).toHaveLength(HEIGHT);
  return Object.fromEntries(TITLES.map((title) => [title, drawn.findIndex((row) => row.includes(title))]));
}

test("the title of a group stays where it was when it opens, also on a short terminal", () => {
  const place = {};
  const folded = titles([], place);
  expect(TITLES.map((title) => folded[title])).toEqual([2, 4, 6, 8]);
  for (const [i, part] of ["todo", "waiting", "done", "archived"].entries()) {
    const opened = titles([part], place, i);
    for (const title of TITLES.slice(0, i + 1)) expect([part, title, opened[title]]).toEqual([part, title, folded[title]]);
    expect(titles([], place, i)).toEqual(folded);
  }
});

test("there is an empty line around each part with a title of its own, and around the ones that are together, also when they are folded", () => {
  const groups = [["Board"], ["Wiki", "Routines"], ["Favorites"], ["Notes"], ["Files"]].map((ids) => ({
    ids, front: ids[0], heads: ids.map((id) => ({ id: `part ${id}`, of: id, title: id, folded: true })), titled: ids.length > 1 || ids[0] === "Favorites", folded: true, note: "", rows: [],
  }));
  const drawn = sidebarRows({ groups, rows: groups.flatMap(({ heads }) => heads), current: -1, chosen: -1, held: false }, "left", HEIGHT, 40, { small: {}, colorOf: () => undefined, place: {}, rowsOf: () => undefined, adds: () => undefined, does: () => ({}), only() {}, seek() {}, grow() {}, home() {} });
  expect(drawn.map((row) => Bun.stripANSI(textOf(row)).match(/\w+/)?.[0] ?? "").slice(2, 10)).toEqual(["Board", "", "Wiki", "", "Favorites", "", "Notes", "Files"]);
});

test("each link has the sign of its icon, one cell wide, and a title of a list has none", () => {
  const groups = [["Board", "board"], ["Wiki", "book"], ["Routines", "clock"], ["Files", "link"], ["Mine", "rocket"], ["Channels", "hash", true]].map(([title, icon, titled = false]) => ({
    ids: [title], front: title, heads: [{ id: `part ${title}`, of: title, title, icon }], titled, folded: true, note: "", rows: [],
  }));
  const drawn = sidebarRows({ groups, rows: groups.flatMap(({ heads }) => heads), current: -1, chosen: -1, held: false }, "left", HEIGHT, 40, { small: {}, colorOf: () => undefined, place: {}, rowsOf: () => undefined, adds: () => undefined, does: () => ({}), only() {}, seek() {}, grow() {}, home() {} }).map((row) => Bun.stripANSI(textOf(row)));
  expect(drawn.map((row) => row.replace("│", "").trim()).filter(Boolean)).toEqual(["guri", "╥ Board", "¶ Wiki", "○ Routines", "∞ Files", "· Mine", "Channels"]);
  for (const row of drawn) expect(Bun.stringWidth(row)).toBe(40);
});
