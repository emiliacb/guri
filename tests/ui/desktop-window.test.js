/** The program that draws the window, without a screen. It is only tested where somebody built it, because to build it takes minutes. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findProgram, startWindow } from "../../plugins/desktop/window.js";
import { paletteOf } from "../../src/palette.js";
import { ICONS } from "../../plugins/desktop/icons.js";
import { hasEditor } from "../desktop.js";
import { until } from "../setup.js";

await import("../../src/plugins.js"); // what makes "guri/ui" be there
const { away, button, col, field, part, row, text } = await import("../../plugins/desktop/elements.js");
const { boardTree } = await import("../../plugins/desktop/views.js");
const { markdownNodes } = await import("../../plugins/desktop/markdown.js");

const isBuilt = Boolean(findProgram());
const check = test.skipIf(!isBuilt);
const heard = [];
let window;
let count = 0;

/** Presses, writes or clicks, and says what the program answers since then. */
async function act(what) {
  const id = ++count;
  const from = heard.length;
  window.send({ test: { id, ...what } });
  await until(() => heard.some(({ tested }) => tested === id), JSON.stringify(what), 10_000);
  return heard.slice(from);
}

beforeAll(() => {
  if (!isBuilt) return;
  window = startWindow({ args: ["--headless", "600", "400"] });
  window.onSay = (said) => heard.push(said);
  window.send({ theme: paletteOf(), icons: ICONS });
  window.show("words", text("a part of its own"));
  window.show("root", col({ wide: true, tall: true, gap: 8, pad: 20 }, text("the title", { role: "heading" }), field("name", { submit: ["sent"], label: "Name" }), button("Press me", ["pressed", 1]), part("words")));
});
afterAll(() => window?.close());

check("a click says what the element does", async () => {
  expect(await act({ do: "click", key: "button Press me" })).toContainEqual({ act: ["pressed", 1] });
  expect(await act({ do: "click", key: "nothing" })).toContainEqual({ missing: "nothing" });
});

check("a click where a menu has nothing does not close it, and one out of it does", async () => {
  window.show("over", col({ pin: [0, 0, 0, 0] }, away("button Press me", ["closed"]), col({ key: "menu", w: 200, pad: 5, over: { key: "button Press me", side: "bottom", align: "start", gap: 0 } }, text("its title", { h: 60 }), button("Do it", ["did"]))));
  await act({});
  expect(await act({ do: "drag", x: 60, y: 160, tox: 60, toy: 160 })).not.toContainEqual({ act: ["closed"] });
  expect(await act({ do: "click", key: "button Do it" })).toContainEqual({ act: ["did"] });
  expect(await act({ do: "drag", x: 560, y: 360, tox: 560, toy: 360 })).toContainEqual({ act: ["closed"] });
  window.show("over", col({}));
});

check("what goes below a mouse that is still is not what the mouse is over", async () => {
  window.show("over", col({ pin: [0, 0, 0, 0] }, col({ key: "found", scroll: "y", h: 100, w: 200 }, Array.from({ length: 12 }, (_, i) => col({ key: `word ${i}`, h: 32, wide: true, near: ["near", i] })))));
  expect(await act({ do: "move", x: 50, y: 40 })).toContainEqual({ act: ["near", 1] });
  await act({ do: "key", key: "down" });
  window.send({ reveal: "word 9" });
  expect((await act({ do: "key", key: "down" })).filter((said) => said.act)).toEqual([]);
  await Bun.sleep(100);
  expect((await act({})).filter((said) => said.act)).toEqual([]);
  expect((await act({ do: "move", x: 50, y: 42 })).filter((said) => said.act)).toHaveLength(1);
  expect((await act({ do: "move", x: 50, y: 43 })).filter((said) => said.act)).toEqual([]);
  window.show("over", col({}));
});

check("what is written arrives with where the cursor is, and Enter sends it", async () => {
  window.send({ focus: "name" });
  await act({ do: "write", text: "año" });
  expect(window.field("name")).toEqual({ text: "año", before: 3, n: 3 });
  expect(await act({ do: "key", key: "enter" })).toContainEqual({ act: ["sent"] });
});

check("a text for a field that the person changed since then is late", async () => {
  window.send({ set: { field: "name", text: "late", n: 1 } });
  await act({ do: "write", text: "s" });
  expect(window.field("name").text).toBe("años");
  window.write("name", "other");
  await act({ do: "write", text: "s" });
  expect(window.field("name").text).toBe("others");
});

check("what is written takes the place of a text that was picked", async () => {
  window.show("words", field("place", { value: "#website", picked: true }));
  window.send({ focus: "place" });
  await act({ do: "write", text: "i" });
  expect(window.field("place").text).toBe("i");
  window.show("words", text("a part of its own"));
  window.send({ focus: "name" });
});

check("the keys that somebody asks for do not get to the field", async () => {
  window.send({ keys: { escape: ["left"], x: ["x"] } });
  expect(await act({ do: "key", key: "escape" })).toContainEqual({ act: ["left"] });
  await act({ do: "write", text: "xy" });
  expect(window.field("name").text).toBe("othersy");
});

check("only a field that is secret hides what is written", async () => {
  window.show("words", col({}, field("open", { value: "can be read", secret: false }), field("hidden", { value: "cannot be read", secret: true })));
  const tree = JSON.stringify(await act({ tree: true }));
  expect([tree.includes("can be read"), tree.includes("cannot be read")]).toEqual([true, false]);
  window.show("words", text("a part of its own"));
});

check("who does not see the window can know what is in it", async () => {
  const tree = JSON.stringify(await act({ tree: true }));
  for (const name of ["the title", "Press me", "a part of its own", "Name"]) expect(tree).toContain(name);
});

check("what is written goes over a text that was selected", async () => {
  window.write("name", "wrong");
  window.send({ select: "name" });
  await act({ do: "write", text: "ok" });
  expect(window.field("name").text).toBe("ok");
});

check("what scrolls says when its end is far", async () => {
  window.show("root", col({ key: "rows", wide: true, tall: true, scroll: "end", scrolled: ["scrolled"] }, Array.from({ length: 20 }, (_, i) => col({ key: `row ${i}`, h: 50 }))));
  await act({}); // it is drawn
  expect(heard).not.toContainEqual({ act: ["scrolled"], far: true });
  window.send({ center: "row 5" });
  await act({});
  await until(() => heard.some(({ far }) => far));
});

check("a click on what stays goes to it only when it is small at the top, and before that to what is there", async () => {
  const face = col({ key: "small one", h: 66, fill: "back", role: "button", label: "a: said" });
  const stays = { key: "1", small: 66, top: 0, do: ["go"], face };
  const rows = Array.from({ length: 12 }, (_, i) => col({ key: `row ${i}`, h: 50 }));
  window.show("root", col({ key: "under", wide: true, tall: true, scroll: "y" }, col({ h: 40 }), col({ key: "exchange" }, col({ key: "one", stays }, button("Under", ["under"], { h: 40 })), rows)));
  await act({}); // it is drawn
  expect(await act({ do: "click", key: "button Under" })).toContainEqual({ act: ["under"] });
  await act({ do: "wheel", x: 300, y: 200, by: -300 });
  await act({});
  expect(await act({ do: "click", key: "small one" })).toContainEqual({ act: ["go"] });
  window.send({ center: "one" });
  await act({});
  expect(await act({ do: "click", key: "button Under" })).toContainEqual({ act: ["under"] });
});

check("a small face is there only from where it is seen, and not for a message that was passed or is shown again by its name", async () => {
  const stays = { key: "1", small: 66, top: 0, do: ["go"], face: col({ key: "small two", h: 66, fill: "back", role: "button", label: "a: said" }) };
  const rows = (name, length) => Array.from({ length }, (_, i) => col({ key: `${name} ${i}`, h: 50 }));
  const message = col({ key: "around two", stays }, col({ h: 100 }), button("Band", ["band"], { h: 40 }), col({ h: 60 }));
  window.show("root", col({ key: "under", wide: true, tall: true, scroll: "y" }, col({ h: 40 }), col({ key: "exchange two" }, message, rows("answer", 8)), rows("after", 20)));
  await act({}); // it is drawn
  const wheel = async (by) => {
    await act({ do: "wheel", x: 300, y: 200, by });
    await act({});
  };
  const face = async () => (await act({ do: "click", key: "small two" })).every(({ missing }) => !missing);
  await wheel(-60);
  expect(await face()).toBe(false);
  await wheel(-100);
  expect(await face()).toBe(true);
  await wheel(-100);
  window.send({ reveal: "two" });
  await act({});
  await act({});
  expect(await face()).toBe(false);
  await wheel(-900);
  expect(await face()).toBe(false);
});

check("what the mouse selected arrives when it is copied, with the texts that it has", async () => {
  window.show("root", col({ wide: true, tall: true, pad: 20, together: true, key: "texts" }, text("one two", { select: true }), text("three", { select: true })));
  await act({}); // it is drawn
  expect((await act({ do: "drag", x: 21, y: 28, tox: 400, toy: 28 })).filter((said) => said.act)).toEqual([]);
  expect(await act({ do: "key", key: "main+c" })).toContainEqual({ act: ["copy"], text: "one two", texts: [{ path: expect.stringContaining("texts/"), text: "one two", whole: true }] });
});

check("a word that is longer than its line goes on in the next one, but not in a table", async () => {
  const word = "electro".repeat(30);
  const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
  const heights = async (...nodes) => {
    window.show("root", col({ w: 300 }, nodes));
    return all((await act({ tree: true })).at(-1).tree).filter(({ name, children = [] }) => name === word && !children.length).map(({ bounds }) => bounds[3]);
  };
  const [paragraph, quote, item, notice] = await heights(markdownNodes({}, { text: `${word}\n\n> ${word}\n\n- ${word}` }, "one"), text(word, { wrap: true }));
  for (const height of [paragraph, quote, item, notice]) expect(height).toBeGreaterThan(80);
  expect((await heights(markdownNodes({}, { text: `| ${word} |\n|---|\n| x |` }, "two")))[0]).toBeLessThan(30);
});

check("the mouse drags a code and a table from where they have no text, which it selects", async () => {
  const cells = (text) => `|${`${text}|`.repeat(12)}`;
  const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
  const lefts = async () => all((await act({ tree: true })).at(-1).tree).filter(({ name }) => /^long|^cell/.test(name)).map(({ bounds }) => bounds[0]);
  const draw = async () => {
    window.show("root", col({}));
    await act({});
    window.show("root", col({ w: 500, together: true, key: "texts" }, markdownNodes({}, { text: `\`\`\`\n${"long ".repeat(90)}\n\`\`\`\n\n${cells("cell")}\n${cells("---")}` }, "one")));
    await act({});
  };
  for (const [y, i, text, blank] of [[20, 0, 200, { x: 200, y: 4 }], [62, 1, 170, { x: 145, y: 62 }]]) {
    await draw();
    const before = await lefts();
    await act({ do: "drag", ...blank, tox: blank.x - 60, toy: blank.y });
    expect((await act({ do: "key", key: "main+c" })).filter((said) => said.text)).toEqual([]);
    expect(Math.round((await lefts())[i] - before[i])).toBe(-60);
    await draw();
    await act({ do: "drag", x: text, y, tox: text - 60, toy: y });
    expect((await act({ do: "key", key: "main+c" })).some((said) => said.text)).toBe(true);
    expect(await lefts()).toEqual(before);
  }
});

check("an image has its place before it arrives, is never wider than the text, and is its name if it cannot be read", async () => {
  const names = ["1", "2", "3"].map((one) => `${one.repeat(16)}.jpg`);
  const text = names.map((name) => `[image ${name}]`).join(" and ");
  const draw = (w) => window.show("root", col({ w, gap: 8 }, markdownNodes({}, { text, images: { [names[0]]: [1200, 400], [names[1]]: [300, 900], [names[2]]: [90, 30] } }, "one")));
  const sizes = async () => {
    const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
    return all((await act({ tree: true })).at(-1).tree).filter(({ name }) => /image/.test(name)).map(({ name, bounds }) => [name, ...bounds.slice(2).map(Math.round)]);
  };
  const before = [["An image", 420, 140], ["An image", 107, 320], ["An image", 90, 30]];
  draw(500);
  expect(await sizes()).toEqual(before);
  window.send({ image: names[0], data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" });
  window.send({ image: names[2], data: "" });
  await until(async () => (await sizes())[2][0] === `[image ${names[2]}]`, "its name");
  expect((await sizes()).slice(0, 2)).toEqual(before.slice(0, 2));
  draw(300);
  expect((await sizes())[0]).toEqual(["An image", 300, 100]);
});

check("a column of a table is never less than its longest word, and what does not fit is at the side", async () => {
  const table = (columns) => `|${" Column |".repeat(columns)}\n|${" --- |".repeat(columns)}\n|${" some words |".repeat(columns)}`;
  const cells = async (columns) => {
    window.show("root", col({ w: 400 }, markdownNodes({}, { text: table(columns) }, "one")));
    await act({});
    const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
    return all((await act({ tree: true })).at(-1).tree).filter(({ name }) => /^(Column|some words)$/.test(name)).map(({ bounds: [x, y, , h] }) => ({ x: Math.round(x), y, h }));
  };
  window.show("root", col({ w: 400 }, markdownNodes({}, { text: "| One | Two |\n| --- | --- |\n| a | b | c |\n| d |\n| e | f |" }, "one")));
  await act({});
  const drawn = JSON.stringify((await act({ tree: true })).at(-1).tree);
  expect(["One", "Two", "a", "b", "c", "d", "e", "f"].filter((name) => !drawn.includes(`"name":"${name}"`))).toEqual([]);
  const few = await cells(2), many = await cells(4);
  expect(few[3].h).toBeLessThan(30); // in one line
  expect(many.slice(1, 4).every(({ x }, i) => x - many[i].x >= 74)).toBe(true);
  expect(new Set(many.slice(0, 4).map(({ y }) => y)).size).toBe(1);
});

test("a message with a very wide row does not take all the memory", () => {
  const [{ in: [table] }] = markdownNodes({}, { text: `a|b\n-|-\n${"x|".repeat(20_000)}${"\n|".repeat(2_000)}` }, "one");
  expect(table.columns).toBe(50);
  expect(table.in.length).toBe(50 * 2_002);
});

check("the columns of a table share the room as in the page, and a long code does not make it wider", async () => {
  window.show("root", col({ w: 400 }, markdownNodes({}, { text: `| One | Two | Code |\n| --- | --- | --- |\n| a text that asks for a lot of the room | a short text | \`${"long/".repeat(30)}\` |` }, "one")));
  await act({});
  const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
  const drawn = all((await act({ tree: true })).at(-1).tree);
  const [one, two, code] = ["One", "Two", "Code"].map((of) => drawn.find(({ name }) => name === of).bounds);
  expect(two[0] - one[0]).toBeGreaterThan(code[0] - two[0]);
  expect(code[0] + code[2]).toBeLessThanOrEqual(400);
});

check("Tab goes on from what was clicked where no field keeps the keys", async () => {
  const goesTo = async (clicks) => {
    window.show("root", col({ clicks, gap: 8 }, field("name", { label: "Name" }), ["One", "Two", "Three"].map((name) => button(name, [name]))));
    for (const what of [{ do: "click", key: "name" }, { do: "click", key: "button Two" }, { do: "key", key: "tab" }]) await act(what);
    return (await act({ do: "key", key: "enter" })).filter((said) => said.act);
  };
  expect(await goesTo(true)).toEqual([{ act: ["Three"] }]);
  expect(await goesTo(false)).toEqual([{ act: ["One"] }]);
});

check("a conversation says when its beginning is near, and again if it is after it gets more", async () => {
  const lines = (from) => Array.from({ length: 200 - from }, (_, i) => text(`line ${from + i}`, { key: `line ${from + i}` }));
  const show = (from) => window.show("root", col({ wide: true, tall: true }, col({ key: "long", scroll: "end", grow: 1, basis: 0, wide: true, scrolled: ["scrolled"], early: ["before"] }, lines(from))));
  const asked = () => heard.filter(({ act: what }) => what?.[0] === "before").length;
  show(100);
  await act({});
  expect(asked()).toBe(0);
  window.send({ page: "long", by: -50 });
  await until(() => asked() === 1, "the beginning is near");
  await Bun.sleep(300); // it gets to the very top
  show(50);
  await until(() => asked() === 2, "the beginning is near again");
});

/** Where a text is drawn, from the top of the window. */
async function topOf(name) {
  await act({});
  const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
  return all((await act({ tree: true })).at(-1).tree).find((node) => node.name === name).bounds[1];
}

check("all the columns of a board are seen where they fit, whatever their cards say", async () => {
  const card = { id: 1, title: "home", text: "a goal that is much longer than what a column of the board can have in one line", actions: [] };
  const columns = [[card], [card, { ...card, id: 2 }], []].map((cards, i) => ({ title: `Column ${i}`, cards }));
  const app = { state: {}, now: () => 0 };
  window.show("root", col({ wide: true, tall: true }, boardTree(app, { columns }, undefined, 600, false)));
  await act({});
  const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
  const shown = all((await act({ tree: true })).at(-1).tree);
  const [first, second, last] = columns.map(({ title }) => shown.find(({ name }) => name === title).bounds[0]);
  expect(second - first).toBeCloseTo((600 - 40 + 14) / 3, 0);
  expect(last - second).toBeCloseTo(second - first, 0);
});

check("a text says its whole only while it is cut", async () => {
  const says = async (name) => {
    window.show("root", col({ wide: true, tall: true, pad: 20 }, row({ key: "one", w: 200 }, text(name, { cut: true, shrink: true, help: name }))));
    await act({ do: "move", x: 500, y: 300 });
    const [before, after] = ["before", "after"].map((when) => join(tmpdir(), `guri-help-${process.pid}-${when}.png`));
    await act({ picture: before });
    await act({ do: "move", x: 40, y: 30 });
    await act({ picture: after });
    return !Buffer.from(await Bun.file(before).arrayBuffer()).equals(Buffer.from(await Bun.file(after).arrayBuffer()));
  };
  expect(await says("sales")).toBe(false);
  expect(await says("a name that is too long for the place that it has")).toBe(true);
});

check("Page Up goes half of what is seen", async () => {
  window.show("root", col({ wide: true, tall: true }, col({ key: "half", scroll: "end", grow: 1, basis: 0, wide: true, scrolled: ["scrolled"] }, Array.from({ length: 100 }, (_, i) => text(`line ${i}`)))));
  await act({});
  window.send({ page: "half", by: -1 });
  expect(await act({})).not.toContainEqual({ act: ["scrolled"], far: true });
  window.send({ page: "half", by: -1 });
  expect([...await act({}), ...await act({})]).toContainEqual({ act: ["scrolled"], far: true });
  expect(await topOf("line 99")).toBeGreaterThan(400);
  window.send({ end: "half" });
  expect(await topOf("line 99")).toBeLessThan(400);
});

test.skipIf(!hasEditor)("what is read stays where it was when it is written, with a bar that was not there", async () => {
  const lines = Array.from({ length: 60 }, (_, i) => `place ${i}`);
  const title = () => row({ key: "page title", h: 30, wide: true }, text("The garden"));
  const page = (...all) => col({ key: "read", scroll: "y", grow: 1, basis: 0, wide: true }, ...all);
  window.show("root", col({ wide: true, tall: true }, page(title(), col({ gap: 8 }, lines.map((one, i) => text(one, { key: `line ${2 * i}` }))))));
  window.send({ top: "line 60" });
  await act({});
  window.send({ note: { text: lines.join("\n\n"), marks: false, within: "read", is: 1 } });
  window.send({ hold: "read", over: 46 });
  const before = await topOf("place 32");
  window.show("root", col({ wide: true, tall: true }, col({ h: 46 }), page(title(), col({ wide: true }, { t: "note", key: "note", label: "Its text" }))));
  window.send({ down: true });
  expect(await topOf("place 32")).toBeCloseTo(before, 0);
});
