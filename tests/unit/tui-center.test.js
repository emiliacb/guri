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

test("who edited a page is at its very end, apart from its text and its lists, and the start of a wiki is no page", () => {
  const lists = [{ title: "Links to this page", rows: [{ title: "Trip", text: "to eat" }] }];
  const draw = (view) => centerRows(view, 60, 30, { extra: [], place: {}, kept: { saved: {}, save() {} }, run() {} }).map((row) => Bun.stripANSI(textOf(row)).trim());
  const about = "Edited by ana, 24 Dec, 10:20";
  const page = { channel: 5, title: "Food", body: { text: "Eat fish" }, about, outline: [] };
  expect(draw({ kind: "pages", pages: [], page: { ...page, lists } }).join("\n")).toContain(`Trip  to eat\n\n\n${about}  Verify`);
  expect(draw({ kind: "pages", pages: [], page: { ...page, lists: [] } }).join("\n")).toContain(`Eat fish\n\n\n${about}  Verify`);
  const start = draw({ kind: "places", title: "Wiki", isBeside: true, note: "", adds: [], start: [{ title: "Opened lately", rows: [{ title: "Food", text: "" }] }] });
  expect(start.slice(0, 5)).toEqual(["Wiki", "", "Opened lately", "Food", ""]);
});

test("the chats of a page say what each one waits for, brighter if it is for who looks", () => {
  const chats = [
    { id: 7, name: "@ana/menu", progress: { agent: "emilia", state: "todo", on: "emilia", step: "ana asked you for this" } },
    { id: 8, name: "@ana/invoice", progress: { agent: "ana", state: "needs", on: "ana", step: "Waiting for ana", needs: { text: "Which one?" } } },
  ];
  const page = { channel: 5, title: "Wiki", body: { text: "" }, outline: [], lists: [], chats };
  const rows = (width) => centerRows({ kind: "pages", pages: [], page }, width, 20, { extra: [], me: "emilia", colorOf() {}, place: {}, kept: { saved: {}, save() {} }, run() {} }).map(textOf).filter((row) => /menu|invoice/.test(row));
  expect(rows(60).map((row) => Bun.stripANSI(row).trim())).toEqual(["E  menu  ana asked you for this", "A  invoice  Waiting for ana"]);
  expect(rows(60).map((row) => /\[39m ana asked|\[90m Waiting/.test(row))).toEqual([true, true]);
  for (const row of rows(16)) expect(Bun.stringWidth(row)).toBeLessThanOrEqual(16);
});

test("the codes for the terminal in a text that changed are cleaned", () => {
  const bad = "\x1b]0;title\x07\x1b[2J\x9b31m";
  const parts = [{ is: "removed", count: 1, words: [[[0, 3]]] }, { is: "added", count: 1, words: [[]] }, { is: "same", count: 1 }];
  const changes = { before: `one ${bad}\n${bad}`, after: `two ${bad}\n${bad}`, parts, opened: [] };
  const rows = centerRows({ kind: "log", rows: [{ id: 0, title: "ana changed the text", open: true, opens: true, versions: [], changes }] }, 60, 20, { extra: [], place: {}, kept: { saved: {}, save() {} }, run() {} }).map(textOf);
  expect(rows.some((row) => Bun.stripANSI(row).includes("− one"))).toBe(true);
  expect(rows.join("").replace(/\x1b\[[\d;]*m/g, "")).not.toMatch(/[\x00-\x1f\x7f-\x9f]/);
});
