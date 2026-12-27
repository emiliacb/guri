/** The right sidebar of the terminal, on a short screen. */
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
  const drawn = sidebarRows({ tabs: [], rows, current: -1, chosen, held: false }, "right", HEIGHT, 40, { small: {}, colorOf: () => undefined, place, does: () => ({}), tab() {}, seek() {}, home() {} }).map((row) => Bun.stripANSI(textOf(row)));
  expect(drawn).toHaveLength(HEIGHT);
  return Object.fromEntries(TITLES.map((title) => [title, drawn.findIndex((row) => row.includes(title))]));
}

test("the title of a group stays where it was when it opens, also on a short terminal", () => {
  const place = {};
  const folded = titles([], place);
  expect(TITLES.map((title) => folded[title])).toEqual([0, 2, 4, 6]);
  for (const [i, part] of ["todo", "waiting", "done", "archived"].entries()) {
    const opened = titles([part], place, i);
    for (const title of TITLES.slice(0, i + 1)) expect([part, title, opened[title]]).toEqual([part, title, folded[title]]);
    expect(titles([], place, i)).toEqual(folded);
  }
});
