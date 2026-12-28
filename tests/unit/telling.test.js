import { beforeEach, expect, setSystemTime, test } from "bun:test";
import { createTelling, timeIn } from "../../src/telling.js";

const NOW = new Date(2027, 0, 6, 12, 0).getTime(); // a Wednesday
let chat, app, telling, sent, taken, written, warned;
beforeEach(() => {
  [sent, taken, written, warned] = [[], true, "", undefined];
  chat = { agent: "ana", by: "emilia", state: "todo", on: "ana" };
  app = { state: { channel: 31 }, now: () => NOW, me: () => ({ name: "ana" }), agents: () => [{ name: "ana" }, { name: "emilia" }, { name: "guri", model: "sonnet" }], places: () => [{ id: 31, name: "@emilia/contract", progress: chat }, { id: 1, name: "#sales" }] };
  telling = createTelling({ app, field: { text: () => written, set: (text) => { written = text; } }, edit: async (_, input) => { sent.push(input); return taken && {}; }, go(channel) { app.state.channel = channel; }, write() {}, isAsked: () => false, warn({ message }) { warned = message; } });
});
const titles = () => telling.shown()?.choices.map(({ title }) => title).join();
const press = (title) => telling.pick(telling.shown().choices.findIndex((one) => one.title === title));

test("each one is offered what they can say, and nobody anything in the chat of an agent", () => {
  expect([telling.shown().says, titles()]).toEqual(["emilia asked you for this", "Start,Done,I can't,Ask,Not before"]);
  chat = { ...chat, state: "working" };
  expect([telling.shown().says, titles()]).toEqual(["You started", "Done,I can't,Ask,Not before"]);
  app.me = () => ({ name: "emilia" });
  expect([telling.shown().says, titles()]).toEqual(["ana started", "Done"]);
  chat = { ...chat, state: "archived" };
  expect(titles()).toBe("Open again");
  chat = { agent: "guri", state: "working" };
  expect([telling.shown(), telling.options(31)]).toEqual([undefined, []]);
  app.state.channel = 1;
  expect(telling.shown()).toBeUndefined();
});

test("to oneself there is nobody to ask", () => {
  app.places = () => [{ id: 31, name: "@ana/taxes", progress: { ...chat, by: "ana" } }];
  expect([telling.shown().says, titles()]).toEqual(["Not started", "Start,Done,Not before"]);
});

test("what needs words is written in the field, and it is a message again after it or if it is cancelled", async () => {
  press("Start");
  expect(sent.pop()).toEqual({ channel: 31, is: "started" });
  press("Ask");
  expect([telling.shown().says, titles(), telling.placeholder()]).toEqual(["What do you need to know?", "Cancel", "Your question"]);
  press("Cancel");
  expect(telling.submit("hello")).toBe(false);
  press("I can't");
  expect(telling.submit("I have no pen")).toBe(true);
  expect(sent.pop()).toEqual({ channel: 31, is: "failed", text: "I have no pen" });
  expect(telling.submit("hello")).toBe(false);

  taken = false;
  press("Ask");
  telling.submit("which one?");
  await Bun.sleep(0);
  expect([written, titles()]).toEqual(["which one?", "Cancel"]); // the gateway did not take it
});

test("a time is chosen or written, and one that is wrong stays in the field", () => {
  setSystemTime(new Date(NOW - 2 * 3_600_000)); // the clock of the screen is behind the one of the gateway
  press("Not before");
  expect(titles()).toBe("In an hour,Tomorrow at 9:00,Monday at 9:00,Cancel");
  press("In an hour");
  expect(sent.pop().until).toBe(new Date(2027, 0, 6, 13).toISOString().slice(0, 16));
  press("Not before");
  press("Monday at 9:00");
  expect(sent.pop()).toEqual({ channel: 31, is: "waits", until: new Date(2027, 0, 11, 9).toISOString().slice(0, 16) });
  press("Not before");
  telling.submit("soon");
  expect([sent, written, warned.includes("18:00"), telling.now()?.is]).toEqual([[], "soon", true, "waits"]);
  telling.submit("11:00"); // it passed there
  expect(sent.pop().until).toBe(new Date(2027, 0, 7, 11).toISOString().slice(0, 16));
  press("Not before");
  telling.submit("18:00");
  expect(sent.pop().until).toBe(new Date(2027, 0, 6, 18).toISOString().slice(0, 16));
  setSystemTime();
  const at = (...when) => new Date(2027, ...when).getTime();
  expect(["9:30", "2027-01-31", "2027-01-31 18:00", "2027-01-05", "25:00", "", "8"].map((text) => timeIn(text, NOW))).toEqual([at(0, 7, 9, 30), at(0, 31, 9), at(0, 31, 18), undefined, undefined, undefined, undefined]);
});
