import { expect, test } from "bun:test";
import { textOf } from "../../plugins/tui/hits.js";
import "../../src/plugins.js"; // guri/ui, for the plugin

const { centerRows } = await import("../../plugins/tui/center.js");

test("Verify is seen below the text of a page, however narrow the terminal is", () => {
  const about = "Edited by emilia, 24 Dec, 10:20 · Verified by guri, 26 Dec, 16:45";
  const page = { channel: 5, title: "Wiki", body: { text: "Eat fish" }, about, outline: [], lists: [] };
  for (const width of [30, 60, 100]) {
    const did = [];
    const rows = centerRows({ kind: "pages", pages: [], page }, width, 20, { extra: [], place: {}, kept: { saved: {}, save() {} }, run: (...what) => did.push(what) });
    const [{ hits, text }] = rows.filter((row) => textOf(row).includes("Verify"));
    expect(Bun.stringWidth(text)).toBeLessThanOrEqual(width);
    hits.at(-1).run();
    expect(did).toEqual([["text", "v"]]);
    expect(rows.map((row) => Bun.stripANSI(textOf(row)).trim()).join(" ").replace(/[│\s]+/g, " ")).toContain("Verified by guri");
  }
});

test("the lists of a page are below what an agent says while it works on it", () => {
  const page = { channel: 5, title: "Wiki", body: { text: "" }, outline: [], lists: [{ title: "Edited lately", rows: [{ title: "Trip", text: "by ana" }] }] };
  const rows = centerRows({ kind: "pages", pages: [], page }, 60, 20, { extra: ["thinking"], place: {}, kept: { saved: {}, save() {} }, run() {} }).map((row) => Bun.stripANSI(textOf(row)).trim());
  expect(rows.slice(rows.indexOf("thinking")).filter((row, i) => row || i === 1)).toEqual(["thinking", "", "Edited lately", "Trip  by ana"]);
});
