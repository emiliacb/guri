/** The tasks that are found in what people write to each other. */
import { afterEach, expect, test } from "bun:test";
import { createClassifier, examples } from "../../plugins/task-finder/classifier.js";
import { find, heardBy, isSame, isSure } from "../../plugins/task-finder/finder.js";
import { timeIn } from "../../plugins/task-finder/times.js";
import { client, close, createData, createGateway, settle } from "../setup.js";

const NOW = new Date("2030-01-02T10:00").getTime(); // a Wednesday
const found = (text) => {
  const task = find(text, NOW);
  return task && isSure(task) ? task : undefined;
};
const inClock = (ms) => ms && new Date(ms).toLocaleString("sv").slice(0, 16);

test.each([["en", 0.9, 0.55], ["es", 0.9, 0.55], ["mixed", 0.9, 0.6]])("of the examples in %s that it never learned, most of what it suggests is a task", (language, precision, recall) => {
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
  ["traducime la carta del abogado", "asks", "Traducime la carta del abogado", undefined], // a verb that no example has
  ["mañana te mando el invoice", "promises", "Te mando el invoice", "2030-01-03 23:59"],
  // Forms that it learned from other sentences: none of these three is an example.
  ["you need to get the price for Zendesk", "asks", "Get the price for Zendesk", undefined],
  ["I will get the price for Discord", "promises", "Get the price for Discord", undefined],
  ["tenés que conseguir el precio de Zendesk", "asks", "Conseguir el precio de Zendesk", undefined],
])("%s", (text, kind, goal, until) => {
  const task = found(text);
  expect([task.kind, task.goal, inClock(task.until)]).toEqual([kind, goal, until]);
});

test.each([
  "", "ok", "thanks for booking the flights", "ya te mandé el contrato", "anotó los gastos del viaje", "Marta compró las entradas para el sábado", "le avisé a Marta que llegamos tarde", "I'll do it", "te lo mando", "can you hear me?", "you need to see this movie", "I will be late", "tenés que estar cansada", "tenés que hacerlo",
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
  expect(isSame("Get the price for Zendesk", "Get the price for Discord")).toBe(false);
  expect(isSame("", "Send me the invoice")).toBe(false);
});

test.each([367, 734])("it learns from %p sentences as from any other number", (length) => {
  const learned = Array.from({ length }, (_, i) => examples[(i * 7) % examples.length]);
  const classify = createClassifier(learned);
  const right = learned.filter(({ kind, text }) => classify(text).odds > 0 === (kind !== "no"));
  expect(right.length / length).toBeGreaterThan(0.9);
});

test("a message is for the only other one, or for who it names", () => {
  expect(heardBy("hi", "ana", ["ana", "emilia", "emilia"])).toBe("emilia");
  expect(heardBy("hi", "ana", ["ana", "emilia", "juan"])).toBeUndefined();
  expect(heardBy("@Juan hi", "ana", ["ana", "emilia", "juan"])).toBe("juan");
  expect(heardBy("@guri hi", "ana", ["ana", "emilia"])).toBeUndefined();
});

test("a huge text does not stop it", () => {
  find("hi", NOW); // it learns the first time
  const start = performance.now();
  for (const piece of ["\n", " ", '"a ', "“", "a, ", "x? "]) find(piece.repeat(20_000), NOW);
  expect(performance.now() - start).toBeLessThan(1_000);
});

let guri;
afterEach(() => {
  if (!guri) return;
  guri.close();
  close(guri);
  guri = undefined;
});

/** Two people who turned it on in their conversation. @returns what offers the messages of one of them have, in order */
async function talk(one, other, ...lines) {
  guri = createGateway(createData());
  const people = { [one]: await client(guri).login(one), [other]: await client(guri).login(other) };
  const to = (name) => `@${name === one ? other : one}`;
  for (const name of [one, other]) await people[name].ask(`PUT /channels/${encodeURIComponent(to(name))}/hearers/task-finder`, { on: true });
  const ids = [];
  for (const [name, text] of lines) {
    ids.push((await people[name].ask("POST /messages", { channel: to(name), text })).id);
    await settle(guri);
    await Bun.sleep(150); // nobody waits for it
  }
  return ids.map((id) => guri.find("m.id = ?", id)[0].content.offer);
}

test("it offers two tasks that differ only in who they are about", async () => {
  const offers = await talk("emilia", "ana", ["ana", "you need to get the price for Zendesk"], ["ana", "you need to get the price for Discord"]);
  expect(offers.map((offer) => offer?.goal)).toEqual(["Get the price for Zendesk", "Get the price for Discord"]);
});

test("it offers a task to who does it, once, with its time", async () => {
  const [asked, repeated, promised, timed] = await talk("emilia", "ana", ["ana", "me mandás el contrato firmado?"], ["emilia", "dale, te mando el contrato firmado mañana"], ["ana", "yo me encargo de la factura"], ["ana", "can you send me the invoice tomorrow"]);
  expect([asked, repeated, promised]).toMatchObject([{ to: "emilia", goal: "Me mandás el contrato firmado" }, undefined, { to: "ana", goal: "La factura" }]);
  expect(timed).toMatchObject({ to: "emilia", until: new Date(new Date().setHours(23, 59, 0, 0)).setDate(new Date().getDate() + 1) });
});
