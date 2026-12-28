/** What is drawn of a long conversation by the screens that count messages, the window and the terminal. */
import { expect, test } from "bun:test";
import { createDrawn, cutOf } from "../../src/drawn.js";

const messages = Array.from({ length: 1_000 }, (_, i) => ({ id: i + 1 }));
const items = messages.flatMap((message) => [{ type: "day" }, { type: "message", message }]); // a line with each one
const numbers = (some) => some.filter(({ type }) => type === "message").map(({ message }) => message.id);

test("it counts messages, also with other items between them", () => {
  expect(numbers(cutOf(items, { size: 150 }).items)).toEqual(numbers(items).slice(-150));
  const { items: some, above, isCut } = cutOf([...items, { type: "reply" }], { size: 150, until: 600 });
  expect(numbers(some)).toEqual(numbers(items).slice(450, 600));
  expect([above, isCut, some.some(({ type }) => type === "reply")]).toEqual([true, true, false]);
});

test("when nothing comes of asking, it is not drawn again, which would ask at once", async () => {
  let asked = 0;
  let redraws = 0;
  const app = { link: "", messages: () => messages.slice(-10), hasOlder: () => true, hasNewer: () => false, older: async () => { asked++; } };
  const drawn = createDrawn({ app, redraw: () => redraws++, center: { found: () => 0, chosen: () => undefined }, beside: () => undefined, end() {} });
  drawn.of(1);
  await drawn.more(false);
  expect([asked, redraws]).toEqual([1, 0]);
  drawn.bring(app.messages()); // the gateway is there, so it is asked once more
  await Bun.sleep(0);
  expect([asked, redraws]).toEqual([2, 0]);
});

test("going to the end does not move the channel that the person went to meanwhile", async () => {
  let arrive;
  const moved = [];
  const app = { latest: () => new Promise((done) => { arrive = done; }) };
  const drawn = createDrawn({ app, redraw: () => moved.push("redraw"), center: { found: () => 0 }, beside: () => undefined, end: () => moved.push("end") });
  drawn.of(1);
  const gone = drawn.toEnd();
  drawn.of(2);
  arrive();
  await gone;
  expect(moved).toEqual([]);
});
