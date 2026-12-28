/** What a conversation shows, for every screen. */
import { expect, test } from "bun:test";
import { blocksOf, dayName, threadOf, writtenBy } from "../../src/thread.js";

test("a message that nobody wrote at that moment says it, and is never together with another one", () => {
  const messages = [{}, {}, { first: "2099-01-01T09:00:00.000Z" }, { asked: 3 }, {}, {}].map((content, id) => ({ id, author: "emilia", person: true, content: { text: "check the mail", ...content } }));
  expect(messages.map(writtenBy)).toEqual(["", "", "for later", "automatic", "", ""]);
  expect(threadOf(messages, false).filter(({ message }) => message).map(({ again }) => again)).toEqual([false, true, false, false, false, true]);
  expect(writtenBy({ person: false, content: { asked: 3 } })).toBe("");
});

test("each day has a line, and what one person writes in a row is together", () => {
  const at = new Date(2020, 4, 1, 12).getTime();
  const said = [["ana", 0], ["ana", 60_000], ["ana", 6 * 60_000], ["guri", 6 * 60_000], ["guri", 86_400_000]].map(([author, after], id) => ({ id, author, person: true, at: at + after, content: { text: "hi" } }));
  expect(blocksOf(threadOf(said.slice(0, 1), false), false).map(({ type }) => type)).toEqual(["day", "message"]);
  expect(blocksOf(threadOf(said, true), true).map(({ type, again }) => again ?? type)).toEqual(["day", false, true, false, false, "day", false, "reply"]);
  expect(dayName(Date.now())).toBe("Today");
  expect(dayName(at)).toContain("1 May 2020");
});

test("what a person writes until an agent answers is one question, which the first message asks", () => {
  const said = (author, text, { person = true, system } = {}) => ({ author, person, at: 0, content: { text, system } });
  const messages = [said("emilia", "one"), said("emilia", "two"), said("guri", "emilia stopped guri.", { person: false, system: true }), said("emilia", "three"),
    said("guri", "an answer", { person: false }), said("emilia", "four"), said("ana", "five"), said("ana", "six")];
  expect(threadOf(messages, false).filter(({ asks }) => asks).map(({ message }) => message.content.text)).toEqual(["one", "four", "five"]);
});

test("a limit says when it goes on with the hour of who reads, and the day only if it is far", () => {
  const at = new Date(2026, 11, 27, 22).getTime();
  const said = (resets) => threadOf([{ id: 1, author: "guri", at, content: { text: "guri reached its limit", system: true, resets: resets.getTime() } }], false)[0].message.content.text;
  expect(said(new Date(2026, 11, 28, 1, 30))).toBe("guri reached its limit. It can go on at 01:30");
  expect(said(new Date(2027, 0, 3, 12))).toBe("guri reached its limit. It can go on from 3 Jan at 12:00");
});
