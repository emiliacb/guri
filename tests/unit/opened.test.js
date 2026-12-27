import { expect, test } from "bun:test";
import { withOpened } from "../../src/opened.js";

const chat = (id, name, state, from = 1) => ({ id, name: `@guri/${name}`, progress: { from, state, step: "", result: "", ...(state === "needs" && { needs: { text: `Which ${name}?` } }) } });
const said = (id, author, more = {}) => ({ type: "message", message: { id, channel: 1, author, at: id, read: null, content: { text: "hello" }, ...more } });
const opens = (id, author, child, more) => said(id, author, { content: { text: "opened a chat", child }, ...more });
const shown = (items, places, open = []) => withOpened(items, places, (id) => open.includes(id)).map(({ type, line, rows, message }) => type !== "opened" ? message?.content.text ?? type
  : [line, ...rows].map(({ title, rest, depth = -1, channel, open: isOpen, waits, asks, text }) => `${"·".repeat(depth + 1)}${[title, rest].filter(Boolean).join(" ")}${waits ? " ●" : ""}${channel === undefined ? "" : " ›"}${isOpen === undefined ? "" : isOpen ? " ▴" : " ▾"}${asks ? ` ${text}` : ""}`));

test("one channel alone goes to it, and several open the list of them in place", () => {
  const [prices, texts] = [chat(2, "prices", "needs"), chat(3, "texts", "working")];
  expect(shown([opens(10, "guri", prices)], [prices])).toEqual([["prices ● ›"]]);
  const two = [opens(10, "guri", prices), opens(11, "guri", texts), { type: "reply" }];
  expect(shown(two, [prices, texts])).toEqual([["prices, texts ● ▾"], "reply"]);
  expect(shown(two, [prices, texts], ["opened 10"])).toEqual([["prices, texts ▴", "·prices ● › Which prices?", "·texts ›"], "reply"]);
});

test("one that opened others has them below it, and what waits goes up to the closest one that is seen", () => {
  const six = ["one", "two", "three", "four", "five", "six"].map((name, i) => chat(i + 2, name, "working"));
  const places = [...six, chat(20, "deep", "working", 3), chat(21, "deeper", "needs", 20), chat(3, "two", "working", 21)]; // the last one is a circle
  const items = six.map((child, i) => opens(10 + i, "guri", child));
  expect(shown(items, places)).toEqual([["one, two and 4 more ● ▾"]]);
  expect(shown(items, places, ["opened 10"])[0].slice(0, 4)).toEqual(["one, two and 4 more ▴", "·one ›", "·two ● › ▾", "·three ›"]);
  expect(shown(items, places, ["opened 10", "opened 10 3", "opened 10 3 20"])[0].slice(2, 6)).toEqual(["·two › ▴", "··deep › ▴", "···deeper ● › Which deeper?", "·three ›"]);
});

test("a channel of a person is the same, also with what is inside by its name, and a thread is not one", () => {
  const places = [{ id: 1, name: "#sales" }, { id: 2, name: "#sales/trip" }, { id: 3, name: "#sales/trip/hotel" }, { id: 4, name: "#sales/trip/answers", source: 9 }, { id: 5, name: "#sales/food" }];
  const items = [opens(10, "emilia", places[1], { person: true }), opens(11, "emilia", places[4], { person: true }), opens(12, "ana", places[4], { person: true })];
  expect(shown(items, places, ["opened 10", "opened 10 2"])).toEqual([["trip, food ▴", "·trip › ▴", "··hotel ›", "·food ›"], ["food ›"]]);
});

test("the line is below what its author said in that turn, and not below what came later", () => {
  const child = chat(2, "prices", "done");
  const items = [said(1, "emilia", { person: true }), opens(10, "guri", child), said(11, "guri", { read: 1, content: { text: "I asked" } }), opens(12, "guri", child), said(20, "guri", { read: 15, content: { text: "later" } })];
  expect(shown(items, [child])).toEqual(["hello", "I asked", ["prices ›"], ["prices ›"], "later"]);
  expect(withOpened(items, [child], () => false).map(({ under }) => under)).toEqual([undefined, undefined, true, true, undefined]);
});
