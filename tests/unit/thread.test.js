/** What a conversation shows, for every screen. */
import { expect, test } from "bun:test";
import { threadOf, writtenBy } from "../../src/thread.js";

test("a message that nobody wrote at that moment says it, and is never together with another one", () => {
  const messages = [{}, {}, { first: "2099-01-01T09:00:00.000Z" }, { asked: 3 }, {}, {}].map((content, id) => ({ id, author: "emilia", person: true, content: { text: "check the mail", ...content } }));
  expect(messages.map(writtenBy)).toEqual(["", "", "for later", "automatic", "", ""]);
  expect(threadOf(messages, false).filter(({ message }) => message).map(({ again }) => again)).toEqual([false, true, false, false, false, true]);
  expect(writtenBy({ person: false, content: { asked: 3 } })).toBe("");
});
