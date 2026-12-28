/** Writing a page in its place, without a screen. */
import { expect, test } from "bun:test";
import { createCenter } from "../../src/center.js";
import { cursorIn } from "../../src/editing.js";
import { createWriting } from "../../src/writing.js";

/** A page in a field, and a gateway that answers what `answer` says and keeps what `kept` makes of a text. */
function open(text, answer = () => {}, kept = (written) => written) {
  const pages = ["Lisbon trip", "Prices"].map((title) => ({ title, link: title.toLowerCase(), where: "Wiki", also: [] }));
  const page = { mode: "preview" };
  const field = { is: false, keys: false, value: "", marks: undefined, open(given, marks) { Object.assign(field, { is: true, value: given, marks }); }, close() { field.is = field.keys = false; }, show(marks) { field.marks = marks; }, start() { field.keys = true; }, isReady: () => field.is, hasKeys: () => field.keys, text: () => field.value, before: () => field.value, reopen(given) { if (!field.refuses) field.value = given; }, isComposing: () => field.composing, complete(typed, word) { field.value = field.value.slice(0, -typed.length) + word; } };
  const state = { channel: 1, notice: "" };
  const sent = [];
  let now = { text, versions: 1 };
  const message = () => ({ id: 7, channel: 1, title: "Food", content: { text: now.text }, edited: { author: now.author, versions: now.versions }, async save(written, from) {
    sent.push([written, from]);
    await answer();
    if (from !== now.versions) throw Object.assign(new Error("no"), { status: 409 });
    now = { text: kept(written), versions: from + 1, author: "emilia" };
  }, last: async () => message() });
  const gone = [];
  const { canVerify, follows } = createCenter({ app: { state }, showsHalf: true });
  const center = { canVerify, follows, shown: () => ({ page, pages }), show(mode) { page.mode = mode; }, follow: (name) => gone.push(name) };
  const writing = createWriting({ app: { state, agents: () => [], placeName: () => "#wiki/food", titleOf: () => "Food", views: () => [{ kind: "pages", path: "GET /wiki", paths: { list: "GET /wiki/pages" } }], view: () => ({ pages }) }, center, field, redraw() {} });
  const draw = () => writing.update(message(), page.mode);
  return { draw, field, gone, page, writing, sent, state, change(text) { now = { text, versions: now.versions + 1, author: "ana" }; }, write(text) { field.value = text; writing.wrote(); return draw(); }, press: (key) => writing.press(key), save: () => writing.save(message()), cancel: () => writing.cancel(message()), mode(name) { page.mode = name; return draw(); } };
}

test("a page that nobody changed is the same in every mode, with its line breaks", () => {
  const text = "one\r\ntwo  \r\rthree\n";
  const { field, mode, state, write } = open(text);
  for (const name of ["live", "source", "preview", "live"]) expect([name, mode(name).text, mode(name).isHalf]).toEqual([name, text, false]);
  field.value += "x";
  expect(write(field.value).isHalf).toBe(true);
  expect(write(text)).toMatchObject({ isHalf: false, text });
  expect(state.half[7]).toBeUndefined();
});

test("source and live preview are one field, and what is written in it is read in preview", () => {
  const { field, mode, write } = open("ten");
  mode("live");
  field.start();
  write("twelve");
  expect([mode("source").isOpen, field.marks, field.value, field.keys]).toEqual([true, true, "twelve", true]);
  expect(mode("preview")).toMatchObject({ isOpen: false, isHalf: true, text: "twelve" });
  expect([mode("live").text, field.marks, field.value]).toEqual(["twelve", false, "twelve"]);
});

test("what is saved goes over the version that was read, and is not lost if somebody else was faster", async () => {
  const { cancel, change, draw, field, mode, save, sent, write } = open("ten");
  mode("live");
  field.start();
  write("twelve");
  change("eleven");
  expect([draw().text, field.value]).toEqual(["twelve", "twelve"]);
  await save();
  expect(draw()).toMatchObject({ isHalf: true, text: "twelve", problem: expect.stringContaining("ana changed it while you were writing") });
  await save();
  expect([sent, draw()]).toMatchObject([[["twelve", 1], ["twelve", 2]], { isHalf: false, text: "twelve", problem: "" }]);
  await save(); // nothing changed, so it is not verified again
  expect(sent.length).toBe(2);
  write("thirteen");
  cancel();
  expect([draw().text, field.value]).toEqual(["twelve", "twelve"]);
});

test("what was saved with the id that somebody else gave to a block is not half written any more", async () => {
  const { draw, mode, save, write } = open("ten", undefined, (written) => `${written} ^t1`);
  mode("live");
  write("twelve");
  await save();
  expect(draw()).toMatchObject({ isHalf: false, problem: "" });
  expect(mode("preview").text).toBe("twelve ^t1");
});

test("what is written while it is being saved stays, and goes over what was saved", async () => {
  const { draw, field, mode, save, sent, write } = open("ten", () => Bun.sleep(1));
  mode("live");
  write("twelve");
  const saved = save();
  write("twelve and");
  expect(draw().isSaving).toBe(true);
  expect(await saved).toBe(false); // so Done does not end the writing
  expect([draw().text, draw().isHalf, field.value]).toEqual(["twelve and", true, "twelve and"]);
  expect(await save()).toBe(true);
  expect([sent, draw().isHalf]).toEqual([[["twelve", 1], ["twelve and", 2]], false]);
});

test("without a connection what was written stays", async () => {
  const { draw, mode, save, write } = open("ten", () => { throw new Error("offline"); });
  mode("live");
  write("twelve");
  await save();
  expect(draw()).toMatchObject({ isHalf: true, text: "twelve", problem: "offline" });
});

test("a page that somebody else saves is drawn again, also while it has the keys", () => {
  const { change, draw, field, mode } = open("ten");
  mode("live");
  change("eleven");
  draw();
  expect(field.value).toBe("eleven");
  field.start();
  expect(draw().canVerify).toBe(true);
  change("twelve");
  expect([draw().canVerify, field.value]).toEqual([true, "twelve"]); // also with the keys, so it is not a conflict at Done
});

test("the keys choose a page that completes a link, and nothing else", async () => {
  const { draw, field, mode, press, write } = open("");
  mode("live");
  field.start();
  expect(press("enter")).toBe(false);
  write("[[");
  await Bun.sleep(0);
  expect(draw().fits.map(({ title }) => title)).toEqual(["Lisbon trip", "Prices"]);
  press("down");
  expect(draw().chosen).toBe(1);
  expect([press("enter"), field.value]).toEqual([true, "[[Prices]]"]);
  write("[[");
  await Bun.sleep(0);
  expect([press("escape"), draw().fits, press("escape")]).toEqual([true, [], false]);
  write("[[p");
  await Bun.sleep(0);
  expect(draw().fits.length).toBe(2);
});

test("a link of the field goes to a page, or to an address that a message could have too", () => {
  const { gone, mode, writing } = open("[[Prices]] [a](javascript:alert(1)) [b](https://b.example) [c](food)");
  mode("live");
  const opened = [];
  for (const link of ["Prices", "javascript:alert(1)", "JavaScript:alert(1)", " javascript:alert(1)", "data:text/html,<script>", "file:///etc/hosts", "//b.example", "food", "https://b.example", "mailto:ana@b.example"]) writing.follow(link, (address) => opened.push(address));
  expect([gone, opened]).toEqual([["Prices"], ["https://b.example", "mailto:ana@b.example"]]);
});

test("a text that the field does not take is not the one that Done saves over", async () => {
  const { change, draw, field, mode, save, sent, write } = open("ten");
  mode("live");
  field.refuses = true;
  change("eleven");
  draw();
  write("ten!");
  await save();
  expect([sent, draw().problem]).toEqual([[["ten!", 1]], expect.stringContaining("ana changed it")]);
});

test("while a letter is half written the field is not opened again", () => {
  const { change, draw, field, mode } = open("ten");
  mode("live");
  field.composing = true;
  change("eleven");
  draw();
  expect(field.value).toBe("ten");
  field.composing = false;
  draw();
  expect(field.value).toBe("eleven");
});

test("saving does not open the field again, so what was written can still be undone", async () => {
  const { draw, field, mode, save, write } = open("ten");
  mode("live");
  write("twelve");
  let opened = 0;
  field.reopen = () => { opened++; };
  await save();
  draw();
  expect(opened).toBe(0);
});

test("the cursor stays in the same words when the text changes around it, never inside an emoji", () => {
  const old = "one two three";
  for (const [next, at, to] of [["zero one two three", 8, 13], ["one two three four", 8, 8], ["one 👨‍👩‍👧 three", 5, 4], ["one 🙂 two three", 8, 11], ["one two 🙂three", 13, 15]]) expect([next, cursorIn(old, next, at)]).toEqual([next, to]);
  expect(cursorIn("a\none two\nz", "b\nc\none two\ny", 6)).toBe(8); // also with changes before and after its line
  expect(cursorIn("a 🙂 b", "a 🙃 b", 3)).toBe(2);
});
