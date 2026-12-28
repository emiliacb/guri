import { expect, test } from "bun:test";
import { blockOf, blockText, blocksIn, linkableBlocks, markBlock, parsePage, withIds, withoutIds } from "../../src/blocks.js";
import { parseMarkdown } from "../../src/markdown.js";

const TEXT = "# Head\nintro one\ntwo\n\n- a\n  - b\n    more\n- c\n\n  tail\n\n> quoted\n\n```js\ncode ^no\n```\n| a | b |\n|---|---|\n| 1 | 2 |\nafter\r\n\nafter";
const marked = linkableBlocks(TEXT).reduce((text, { mark }) => markBlock(text, mark).text, TEXT);
const drawn = (blocks) => JSON.stringify(blocks, (key, value) => ["id", "apart"].includes(key) ? undefined : value);

test("each block can have an id, which changes nothing of what is read", () => {
  const ids = linkableBlocks(TEXT).map(({ id }) => id);
  expect(new Set(ids).size).toBe(9); // two of them say the same
  expect(blocksIn(marked).filter(({ id }) => id).map(({ type }) => type)).toEqual(["paragraph", "item", "item", "item", "quote", "code", "table", "paragraph", "paragraph"]);
  expect([blockText(marked, blockOf(marked, ids[1])), blockText(marked, blockOf(marked, ids[2])), blockText(marked, blockOf(marked, ids[5]))]).toEqual(["- a\n  - b\n    more", "- b\n  more", "```js\ncode ^no\n```"]);
  expect([drawn(parsePage(marked)), drawn(parseMarkdown(withoutIds(marked)))]).toEqual([drawn(parseMarkdown(TEXT)), drawn(parseMarkdown(TEXT))]);
  expect([linkableBlocks(marked).map(({ id }) => id), linkableBlocks(marked).some(({ mark }) => mark)]).toEqual([ids, false]);
});

test("a code that does not end, a title and a line of marks get none, but one that somebody wrote is read", () => {
  expect(linkableBlocks("# T\n\n---\n\n```\ncode")).toEqual([]);
  expect(blocksIn("# T ^t\n\n- a\n\n^all").map(({ type, id }) => [type, id])).toEqual([["heading", "t"], ["list", "all"], ["item", undefined]]);
  expect(withoutIds("a^b\n2 ^2 = 4\n\n`x ^y`")).toBe("a^b\n2 ^2 = 4\n\n`x ^y`");
});

test("a block that is not there any more gets nothing", () => {
  expect(markBlock("one\n\ntwo", { source: "three", nth: 0, id: "x" })).toEqual({ left: 0 });
  expect(markBlock("one\n\none", { source: "one", nth: 3, id: "x" })).toEqual({ left: 1 });
  expect(markBlock("one ^had", { source: "one", nth: 0, id: "x" })).toEqual({ id: "had", text: "one ^had" });
});

test("the ids that others wrote go to their blocks, also when these changed or have others around", () => {
  const was = "one ^a\n\ntwo ^b";
  expect(withIds("new\n\none\n\ntwo", was, ["a", "b"])).toBe("new\n\none ^a\n\ntwo ^b");
  expect(withIds("one\n\ntwo, and more", was, ["a", "b"])).toBe("one ^a\n\ntwo, and more ^b");
  expect(withIds("one", was, ["a", "b"])).toBe("one ^a");
  expect(withIds("one\n\ntwo", was, ["b"])).toBe("one\n\ntwo ^b"); // who took away the other one had seen it
});
