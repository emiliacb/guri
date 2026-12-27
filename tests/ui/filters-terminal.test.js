/** The filters of the board in the terminal, with the keys and with the mouse. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { addChats, createGateway, until } from "../setup.js";
import { DOWN, ESCAPE, UP, createTerminal } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
const { chooses, click, drag, press, seen, sees } = terminal;
const DAY = 86_400_000;
const kept = async () => (await guri.call("GET /board", {}, { person: "emilia" })).filters.chosen;
const inOrder = (...names) => until(() => names.every((name, i) => !i || seen().indexOf(name) > seen().indexOf(names[i - 1])), () => `${names} in:\n${seen()}`);

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.saveAgent({ name: "nora", model: "mine", password: null });
  addChats(guri, Object.fromEntries([["guri", "bread", 0], ["guri", "tea", 9], ["nora", "milk", 1], ["nora", "salt", 2]].map(([agent, name, days]) => [`${agent}/emilia/${name}`, { agent, by: "emilia", state: "done", result: `${name} is bought`, since: Date.now() - days * DAY }])));
  for (const chat of ["guri/emilia/bread", "guri/emilia/tea", "nora/emilia/milk", "nora/emilia/salt"]) guri.startGoal(guri.channelId(chat), "it is at home");
  await terminal.open();
  terminal.rows.clear();
  terminal.screen.terminal.resize(190, 40); // with room for the four columns beside the panel
  await sees("Board");
  await click("Board");
});
afterAll(() => terminal.screen.kill());

test("the filters of the board open beside its columns, and say how many chats are left", async () => {
  await sees("milk is bought");
  expect(seen()).not.toContain("Between two dates");
  await click("≡ Filters");
  await click("nora", { after: "Agent" });
  await sees("2 of 4");
  await sees("≡ Filters 1");
  await until(() => !seen().includes("tea is bought"));
  await click("Clear");
  await sees("tea is bought");
  expect(await kept()).toMatchObject({ agents: [], sort: "last" });
});

test("a card that is left on another one takes its place, and the order is by hand", async () => {
  await inOrder("bread is bought", "milk is bought", "salt is bought");
  await drag("bread is", "salt is");
  await sees("◉ By hand");
  await inOrder("milk is bought", "salt is bought", "bread is bought");
  await until(async () => (await kept()).sort === "hand");
});

test("the keys go over the filters and to a day of the calendar", async () => {
  await click("≡ Filters");
  await click("≡ Filters");
  await until(async () => { await press(DOWN); return terminal.seen().includes("Enter chooses it") && /7m[^\x1b]*Between/.test([...terminal.rows.values()].join("")); });
  await press("\r");
  await sees("Mo Tu We Th Fr Sa Su");
  await press("\r", UP, "\r"); // today and a week before
  await sees("3 of 4");
  await until(() => !seen().includes("tea is bought"));
  await press(ESCAPE);
  await until(() => !seen().includes("Mo Tu We"));
});
