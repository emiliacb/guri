import { expect, test } from "bun:test";
import { textOf } from "../../plugins/tui/hits.js";
import "../../src/plugins.js"; // guri/ui, for the plugin

const { centerRows } = await import("../../plugins/tui/center.js");

test("the lists of a page are below what an agent says while it works on it", () => {
  const page = { channel: 5, title: "Wiki", body: { text: "" }, outline: [], lists: [{ title: "Edited lately", rows: [{ title: "Trip", text: "by ana" }] }] };
  const rows = centerRows({ kind: "pages", pages: [], page }, 60, 20, { extra: ["thinking"], place: {}, run() {} }).map((row) => Bun.stripANSI(textOf(row)).trim());
  expect(rows.slice(rows.indexOf("thinking")).filter((row, i) => row || i === 1)).toEqual(["thinking", "", "Edited lately", "Trip  by ana"]);
});
