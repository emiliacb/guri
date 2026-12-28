import { expect, test } from "bun:test";
import { createOrder, inOrder } from "../../src/order.js";
import { close, createData, createGuri } from "../setup.js";

const turn = (person, at, more) => ({ key: `${person} ${at}`, person, root: at, at, since: more?.wrote ? at : at + 600_000, host: "near", ...more });
const many = (count, make) => Array.from({ length: count }, (_, i) => make(i));
const keys = (turns) => turns.map(({ key }) => key);

test("a person who asks one thing does not wait for the thousand of another one", () => {
  const flood = many(1_000, (i) => turn("emilia", i, { wrote: i + 1 }));
  const guest = turn("ana", 5_000, { wrote: 5_001 });
  expect(keys(inOrder([...flood, guest])).indexOf(guest.key)).toBe(1);
  expect(inOrder([...flood, guest], [flood[0]])[0]).toBe(guest);
});

test("what a person just wrote goes before their three hundred routines, the newest first", () => {
  const routines = many(300, (i) => turn("emilia", i, { root: "routines of emilia" }));
  const [old, now] = [turn("emilia", 1_000, { wrote: 1 }), turn("emilia", 2_000, { wrote: 2 })];
  expect(keys(inOrder([...routines, old, now])).slice(0, 3)).toEqual([now, old, routines[0]].map(({ key }) => key));
  const chat = turn("emilia", 3_000);
  expect(inOrder([...routines.slice(1), chat], [routines[0]])[0]).toBe(chat); // each thing that was asked takes its turn
});

test("of two persons, the one who has waited longest since their last answer goes first", () => {
  const [early, late] = [turn("emilia", 1, { wrote: 1, since: 900 }), turn("ana", 500, { wrote: 2 })];
  expect(inOrder([early, late])).toEqual([late, early]);
});

test("the order comes from the messages, so it is the same when guri opens again", async () => {
  const dir = createData();
  const guri = createGuri(dir);
  guri.stopped = true; // so all of it waits
  const one = guri.create("@guri/one", "emilia", "emilia", "one");
  const { id: asked } = guri.find("m.channel = ? AND m.author = 'emilia'", one)[0];
  guri.dispatch({ channel: guri.channelId("guri/emilia"), author: "emilia", content: { text: "every day", asked } });
  guri.create("@guri/two", "emilia", "emilia", "two");
  guri.send("mine", { channel: "guri/ana", author: "ana" });
  const order = inOrder(createOrder(guri).waiting(() => false));
  const mine = order.filter(({ person }) => person === "emilia").map(({ key }) => guri.channelPath(guri.states.get(key).channel));
  expect(mine).toEqual(["guri/emilia/two", "guri/emilia/one", "guri/emilia"]);
  expect(order.findIndex(({ person }) => person === "ana")).toBeLessThan(2);
  await close(guri);
  const again = createGuri(dir);
  again.stopped = true;
  expect(inOrder(createOrder(again).waiting(() => false))).toEqual(order);
  await close(again);
});
