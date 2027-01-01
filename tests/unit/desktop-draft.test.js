/** What swap() of the window does when the person wrote while it was on its way. With the real program it is in tests/ui/desktop-voice.test.js. */
import { expect, test } from "bun:test";
import { createDraft } from "../../plugins/desktop/draft.js";
import { createWindow } from "../../plugins/desktop/window.js";

/** Puts a part in a text, and then the program says that it was late because it has `now`. @returns what the field has at the end, and the cursor */
function late(was, [from, to, text], now) {
  const sent = [];
  const window = createWindow((line) => sent.push(line.set));
  const field = createDraft({ window, isClosed: () => false, giveBack() {}, redraw() {} });
  window.hear({ typed: "draft", text: was, before: was.length, n: 1 });
  field.swap(from, to, text);
  window.hear({ typed: "draft", text: now, before: now.length, n: 2 });
  field.late(sent[0].step);
  return [window.field("draft").text, window.field("draft").before];
}

test.each([
  ["at the end of what is being written", "So fa", [5, 5, " Here."], "So far", ["So far Here.", 12]],
  ["before what is written at the end", "So. Then", [3, 3, " Here."], "So. Then x", ["So. Here. Then x", 16]],
  ["after what is written at the start", "So.", [3, 3, " Here."], "And so.", ["And so. Here.", 13]],
  ["where the text was taken away", "So far away", [6, 6, " Here"], "So", ["So Here", 7]],
  ["a correction whose words are still there", "the ploy", [0, 8, "deploy"], "the ploy now", ["deploy now", 10]],
  ["but not one whose words the person changed", "the ploy it", [0, 8, "deploy"], "the play it", ["the play it", 11]],
])("what was late goes once more: %s", (_, was, part, now, ends) => {
  expect(late(was, part, now)).toEqual(ends);
});

test("what is late again goes again, after each letter", () => {
  const sent = [];
  const window = createWindow((line) => sent.push(line.set));
  const field = createDraft({ window, isClosed: () => false, giveBack() {}, redraw() {} });
  field.swap(0, 0, "Here.");
  for (const [n, text] of [[1, "a"], [2, "ab"], [3, "abc"]]) {
    window.hear({ typed: "draft", text, before: n, n });
    field.late(sent.at(-1).step);
  }
  expect([window.field("draft").text, sent.length]).toEqual(["abcHere.", 4]);
});

test("what was late in a workspace is not written in the next one", () => {
  const sent = [];
  const window = createWindow((line) => line.set && sent.push(line.set));
  let isClosed = false;
  const before = createDraft({ window, isClosed: () => isClosed, giveBack() {}, redraw() {} });
  before.swap(0, 0, "Of the first one.");
  isClosed = true;
  window.forget("draft");
  const after = createDraft({ window, isClosed: () => false, giveBack() {}, redraw() {} });
  for (const field of [before, after]) field.late(sent[0].step);
  expect([after.text(), sent.length]).toEqual(["", 1]);
});
