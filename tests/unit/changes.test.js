/** The words of the log of what changed. */
import { expect, test } from "bun:test";
import { changesOf, createChanges } from "../../src/changes.js";
import { when } from "../../src/thread.js";

const at = Date.now();
const titles = (log) => changesOf(log).map(({ title }) => title);

test("each change is a line in words, the last one first", () => {
  expect(titles([
    { at, by: "emilia", was: { goal: null } }, { at, by: "emilia", was: { goal: "sell", deadline: null } }, { at, by: "guri", was: { archived: null } },
    { at, by: "ana", was: { archived: true } }, { at, by: "emilia", was: { access: false } }, { at, by: "emilia", was: { access: true } }, { at, by: "ana", was: { stopped: null } }, { at, by: "ana", was: { skipped: false } },
  ])).toEqual([
    "ana archived it by skipping it", "ana stopped it", "emilia took its access away", "emilia gave it access", "ana opened it again", "guri archived it", "emilia changed the goal and set the deadline", "emilia set the goal",
  ].map((text) => `${text}, ${when(at)}`));
});

test("an open one says what there was before, and for a text what it said after", () => {
  const log = [{ at, by: "emilia", was: { text: "one" } }, { at, by: "guri", was: { stopped: null } }, { at, by: "ana", was: { text: "two" } }, { at, by: "ana", was: { goal: null, model: "opus" } }];
  expect(changesOf(log, "three").map(({ versions }) => versions)).toEqual([
    [{ title: "The goal before", text: "It had nothing" }, { title: "The model before", text: "opus" }],
    [{ title: "Before", text: "two" }, { title: "After", text: "three" }],
    [],
    [{ title: "Before", text: "one" }, { title: "After", text: "two" }],
  ]);
});

test("of a long text only what changed is shown, and all what it said is there to restore", () => {
  const [{ versions, before }] = changesOf([{ at, by: "emilia", was: { text: "# Food\n\nFish\n\nBread\n\nThe end" } }], "# Food\n\nFish and rice\n\nThe end");
  expect(versions.map(({ text }) => text)).toEqual(["…\n\nFish\n\nBread\n\n…", "…\n\nFish and rice\n\n…"]);
  expect(before).toBe("# Food\n\nFish\n\nBread\n\nThe end");
  expect(changesOf([{ at, by: "emilia", was: { text: "a\nb" } }], "a\nb\nc")[0].versions.map(({ text }) => text)).toEqual(["Nothing", "…\n\nc"]);
});

test("a screen that compares the texts gets them whole", () => {
  const log = [{ at, by: "emilia", was: { text: "one" } }, { at, by: "ana", was: { text: "two" } }, { at, by: "ana", was: { goal: null } }];
  expect(changesOf(log, "three", undefined, true).map(({ versions, texts }) => texts ?? versions)).toEqual([[{ title: "Before", text: "It had nothing" }], { before: "two", after: "three" }, { before: "one", after: "two" }]);
});

test("the log of a private conversation is the one of its agent, and a row has changes once its log came", async () => {
  const asked = [];
  let drawn;
  const next = () => new Promise((done) => { drawn = done; });
  const changes = createChanges({ app: { async call(path, input) { asked.push([path, input]); return [{ at, by: "ana", was: { color: null } }]; } }, redraw: () => drawn() });
  const row = { id: 4, name: "@claude" };
  expect(changes.has(row)).toBe(false);
  changes.ask(changes.placeOf(row));
  await next();
  expect([changes.has(row), changes.has({ id: 4, name: "#sales" })]).toEqual([true, false]);
  expect([...asked, Object.values(changes.placeOf({ id: 9, name: "@claude/prices" }))]).toEqual([["GET /agents/:name/log", { name: "claude" }], ["GET /channels/:channel/log", { channel: 9 }]]);
});

test("what is verified after a change keeps what the change had before, and has nothing to go back to", () => {
  const log = [{ at, by: "emilia", was: { text: "one" } }, { at, by: "guri", was: { verified: undefined } }, { at, by: "ana", was: { verified: at } }];
  expect(changesOf(log, "two").map(({ before, versions }) => [before, versions.map(({ text }) => text)])).toEqual([[undefined, []], [undefined, []], ["one", ["one", "two"]]]);
});
