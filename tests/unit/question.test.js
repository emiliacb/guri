import { beforeEach, expect, test } from "bun:test";
import { createQuestion } from "../../src/question.js";

const price = { text: "Which price?", why: "It changes the page", options: [{ title: "Month", note: "What most do" }, { title: "Year" }] };
const plans = { text: "Which plans?", many: true, options: [{ title: "Free" }, { title: "Team" }, { title: "Large" }] };
let sent, works, chat, app, question, written;
beforeEach(() => {
  [sent, works, written] = [[], true, ""];
  chat = { state: "needs", needs: { id: 77, failed: false, text: "Which price?", questions: [price, plans, { text: "And the name?" }] } };
  app = { me: () => ({ name: "emilia" }), agents: () => [{ name: "helper", model: "mine" }], state: { channel: 31, hosts: {} }, places: () => [{ id: 31, progress: chat }, { id: 1 }] };
  question = createQuestion({ app, field: { text: () => written, set: (text) => { written = text; } }, edit: async (path, { answers }) => { sent.push([...answers]); return works ? {} : undefined; } });
});
const press = (...keys) => keys.map((key) => question.press(key)).at(-1);
const titles = () => question.shown().choices.map(({ title, picked }) => (picked ? "✓" : "") + title).join();

test("the questions come one at a time, and the answers go together after the last one", () => {
  expect(question.shown()).toMatchObject({ text: "Which price?", why: "It changes the page", step: "1 of 3", chosen: 0 });
  expect(titles()).toBe("Month,Year,Skip");
  press("2");
  expect([question.shown().step, titles()]).toEqual(["2 of 3", "Free,Team,Large,Back,Skip"]);
  press("1", "3", "1", "2");
  expect(titles()).toBe("Free,✓Team,✓Large,Next,Back,Skip");
  press("down", "down", "down", "enter");
  expect([question.shown().text, titles(), sent]).toEqual(["And the name?", "Back,Skip", []]);
  question.submit("Plans");
  expect([sent, question.shown()]).toEqual([[["Year", ["Large", "Team"], "Plans"]], undefined]);
});

test("one can be skipped, or answered again, also in other words", () => {
  press("1", "up", "up", "enter");
  expect([question.shown().step, titles()]).toEqual(["1 of 3", "✓Month,Year,Skip"]);
  question.submit("Both");
  press("1");
  question.submit("and one more");
  press("down", "enter");
  expect(sent).toEqual([["Both", ["Free", "and one more"], null]]);
});

test("when the gateway does not take the answers they stay, and other questions start again", async () => {
  works = false;
  for (const text of ["a", "b", "c"]) question.submit(text);
  await Bun.sleep(1);
  expect([question.shown().step, written]).toEqual(["3 of 3", "c"]);
  question.submit("d");
  await Bun.sleep(1);
  expect(written).toBe("c"); // something else was being written
  written = "";
  question.submit("d");
  app.state.channel = 1;
  await Bun.sleep(1);
  expect(written).toBe("");
  app.state.channel = 31;
  chat = { state: "needs", needs: { id: 78, failed: true, questions: [{ text: "It failed", options: [{ title: "Try again" }, { title: "Archive and skip it" }] }] } };
  expect([question.shown().step, titles()]).toEqual(["", "Try again,Archive and skip it"]);
});

test("the answers of a chat stay while another one is answered", () => {
  press("2");
  const first = chat;
  chat = { state: "needs", needs: { id: 78, questions: [price, plans] } };
  press("1");
  chat = first;
  expect(question.shown().step).toBe("2 of 3");
});

test("nothing is asked if the agent only said something, or in a channel without a chat", () => {
  chat = { state: "needs", needs: { id: 79, questions: [{ text: "I am lost", options: [] }] } };
  expect([question.shown(), question.submit("go on"), press("1")]).toEqual([undefined, false, false]);
  app.state.channel = 1;
  expect(question.shown()).toBe(undefined);
});

test("who asks it does not answer it", () => {
  Object.assign(chat, { agent: "emilia", on: "ana" });
  expect(question.shown()).toBeUndefined();
  Object.assign(chat, { agent: "ana", on: "emilia" });
  expect(question.shown().text).toBe("Which price?");
  chat.needs = { id: 78, failed: false, text: "Which one?", questions: [{ text: "Which one?", options: [] }] };
  expect([question.shown().text, titles(), question.press("enter")]).toEqual(["Which one?", "", false]); // only words answer it
});
