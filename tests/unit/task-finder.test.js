/** The tasks that are found in what people write to each other. */
import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { examples } from "../../plugins/task-finder/classifier.js";
import { find, heardBy, isSame, isSure, learn, traitsOf } from "../../plugins/task-finder/finder.js";
import { timeIn } from "../../plugins/task-finder/times.js";
import { addPlugin, close, createData, createGuri } from "../setup.js";

const NOW = new Date("2030-01-02T10:00").getTime(); // a Wednesday
const found = (text) => {
  const task = find(text, NOW);
  return task && isSure(task, {}) ? task : undefined;
};
const inClock = (ms) => ms && new Date(ms).toLocaleString("sv").slice(0, 16);

test.each([["en", 0.9, 0.5], ["es", 0.9, 0.35], ["mixed", 0.9, 0.5]])("of the examples in %s that it never learned, most of what it suggests is a task", (language, precision, recall) => {
  const held = examples.filter((one) => one.isHeld && one.language === language);
  const tasks = held.flatMap(({ kind, text }) => found(text) ? [{ kind, was: found(text).kind }] : []);
  const right = tasks.filter(({ kind, was }) => kind === was).length;
  expect(right / tasks.length).toBeGreaterThanOrEqual(precision);
  expect(right / held.filter(({ kind }) => kind !== "no").length).toBeGreaterThanOrEqual(recall);
});

test.each([
  ["can you send me the contract tomorrow", "asks", "Send me the contract", "2030-01-03 23:59"],
  ["yo me encargo de la factura", "promises", "La factura", undefined],
  ["Hi! How are you? Could you please update the budget spreadsheet by Friday? Thanks", "asks", "Update the budget spreadsheet", "2030-01-04 23:59"],
  ["che Juan, podés arreglar la impresora?", "asks", "Arreglar la impresora", undefined],
  ["mañana te mando el invoice", "promises", "Te mando el invoice", "2030-01-03 23:59"],
])("%s", (text, kind, goal, until) => {
  const task = found(text);
  expect([task.kind, task.goal, inClock(task.until)]).toEqual([kind, goal, until]);
});

test.each([
  "", "ok", "thanks for booking the flights", "ya te mandé el contrato", "I'll do it", "te lo mando", "can you hear me?",
  "> can you send me the contract tomorrow", "```\ncan you send me the contract tomorrow\n```", 'she said "can you send me the contract tomorrow"',
  `can you send me the contract tomorrow ${"x ".repeat(300)}`,
])("nothing is suggested of %p", (text) => expect(found(text)).toBeUndefined());

test.each([
  ["send it tomorrow at 5", "send it", "2030-01-03 17:00"],
  ["mandalo mañana a la mañana", "mandalo", "2030-01-03 12:00"],
  ["el lunes a la mañana llamo", "llamo", "2030-01-07 12:00"],
  ["pasado mañana a las 17:30 voy", "voy", "2030-01-04 17:30"],
  ["antes de las 6 lo subo", "lo subo", "2030-01-02 18:00"],
  ["call me at 9pm", "call me", "2030-01-02 21:00"],
  ["in 2 hours I leave", "I leave", "2030-01-02 12:00"],
  ["on Wednesday we go", "we go", "2030-01-09 23:59"],
  ["it was at 9am", "it was", undefined],
  ["buy 2 people a cake", "buy 2 people a cake", undefined],
])("the time of: %s", (text, rest, until) => {
  const time = timeIn(text, NOW);
  expect([time.rest, inClock(time.until)]).toEqual([rest, until]);
});

test("two goals are the same if they are of the same thing", () => {
  expect(isSame("Me mandás el contrato", "Te mando el contrato")).toBe(true);
  expect(isSame("Send me the contract", "Send me the invoice")).toBe(false);
  expect(isSame("", "Send me the invoice")).toBe(false);
});

test("a message is for the only other one, or for who it names", () => {
  expect(heardBy("hi", "ana", ["ana", "emilia", "emilia"])).toBe("emilia");
  expect(heardBy("hi", "ana", ["ana", "emilia", "juan"])).toBeUndefined();
  expect(heardBy("@Juan hi", "ana", ["ana", "emilia", "juan"])).toBe("juan");
  expect(heardBy("@guri hi", "ana", ["ana", "emilia"])).toBeUndefined();
});

test("what is dismissed is suggested less, but never all of it is off", () => {
  const task = { kind: "asks", odds: 2 };
  const dismissed = learn(learn({}, traitsOf(task), false), traitsOf(task), false);
  expect([isSure(task, {}), isSure(task, dismissed), isSure({ ...task, kind: "promises", until: 1 }, dismissed)]).toEqual([true, false, true]);
  let learned = {};
  for (let i = 0; i < 50; i++) learned = learn(learned, traitsOf(task), false);
  expect(isSure({ ...task, odds: 5 }, learned)).toBe(true);
});

test("a huge text does not stop it", () => {
  find("hi", NOW); // it learns the first time
  const start = performance.now();
  for (const piece of ["\n", " ", '"a ', "“", "a, ", "x? "]) find(piece.repeat(20_000), NOW);
  expect(performance.now() - start).toBeLessThan(1_000);
});

let guri;
afterEach(() => { if (guri) close(guri); guri = undefined; });

/** Two people who already talk, in a gateway that keeps what is offered. */
function create() {
  const dir = createData();
  addPlugin(dir, "offers", "export const offer = (input) => { globalThis.offersForTests.push(input); return {}; }; export const before = () => globalThis.offersForTests.map(({ message, to, goal }) => ({ id: message, offer: { to, goal } }));", { "message/offer": { function: "offer", by: "plugin", help: "for the tests" }, "message/before": { function: "before", by: "plugin", help: "for the tests" } });
  globalThis.offersForTests = [];
  guri = createGuri(dir);
  guri.send("hola", { channel: "@ana", author: "emilia" });
}
async function hears(text, author = "ana") {
  const channel = guri.channelId("ana/emilia");
  const { id } = guri.send(text, { channel, author });
  await guri.call("message/task-finder/heard", { message: { id, text, author }, people: ["ana", "emilia"] }, { person: author });
  return id;
}
const kept = () => JSON.parse(readFileSync(join(guri.dir, "task-finder.json"), "utf8"));

test("it offers a task to who does it, once, and keeps nothing of what was written", async () => {
  create();
  const asked = await hears("me mandás el contrato firmado?");
  await hears("dale, te mando el contrato firmado mañana", "emilia");
  const promised = await hears("yo me encargo de la factura");
  expect(offersForTests).toEqual([{ message: asked, to: "emilia", goal: "Me mandás el contrato firmado" }, { message: promised, to: "ana", goal: "La factura" }]);

  await guri.call("message/task-finder/answered", { message: asked, accepted: false }, { person: "emilia" });
  expect(kept().learned).toEqual({ asks: -0.25, open: -0.25 });
  expect(JSON.stringify(kept())).not.toMatch(/contrato|factura/);
  await guri.call("task-finder/reset", { owner: "emilia", agents: [] });
  expect(kept).toThrow();
});

test("a person sees at most three in a day, also when they are written at once", async () => {
  create();
  await Promise.all(["can you send me the contract tomorrow", "could you review my pull request before lunch?", "please book the flights to Rome", "can you call the plumber today?", "don't forget to pay the electricity bill"].map((text) => hears(text)));
  expect(offersForTests).toHaveLength(3);
});
