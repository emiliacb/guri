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

let chats;

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.saveAgent({ name: "nora", model: "mine", password: null });
  addChats(guri, chats = Object.fromEntries([["guri", "bread", 0], ["guri", "tea", 9], ["nora", "milk", 1], ["nora", "salt", 2]].map(([agent, name, days]) => [`${agent}/emilia/${name}`, { agent, by: "emilia", state: "done", result: `${name} is bought`, since: Date.now() - days * DAY }])));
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
  await click("N  nora");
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

test("a card goes where the line is, also between two others, and stays if it is left on itself", async () => {
  await click("Name", { after: "Order" });
  await inOrder("bread is bought", "milk is bought", "salt is bought", "tea is bought");
  const spot = (text, down = 0, right = 0) => {
    const rows = seen().split("\n");
    const row = rows.findIndex((one) => one.includes(text));
    return [rows[row].indexOf(text) + 1 + right, row + 1 + down].join(";");
  };
  const carry = async (from, to) => { for (const key of [`0;${from}M`, `32;${from.replace(/\d+$/, (row) => Number(row) + 1)}M`, `32;${to}M`, `0;${to}m`]) await press(`\x1b[<${key}`); };
  await carry(spot("bread is"), spot("bread is", 0, 18)); // out of its words and back
  expect(await kept()).toMatchObject({ sort: "name" });
  await carry(spot("bread is"), spot("milk is", 1)); // the row between two cards
  await sees("◉ By hand");
  await inOrder("milk is bought", "bread is bought", "salt is bought", "tea is bought");
  await carry(spot("tea is"), spot("milk is", 1, 15));
  await inOrder("milk is bought", "tea is bought", "bread is bought", "salt is bought");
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

test("a card goes to the one that the mouse was on, also if others left before it lets go, and stays if that one did", async () => {
  await click("≡ Filters");
  await click("Name", { after: "Order" });
  await click("Clear");
  await inOrder("bread is bought", "milk is bought", "salt is bought", "tea is bought");
  const spot = (text, down = 0) => {
    const rows = seen().split("\n");
    const row = rows.findIndex((one) => one.includes(text));
    return `${rows[row].indexOf(text) + 1};${row + 1 + down}`;
  };
  /** Leaves a card below another one, after a third one, or that one, goes to another column. */
  async function leave(name, other, gone) {
    const [from, to] = [spot(`${name} is`), spot(`${other} is`, 1)];
    for (const key of [`0;${from}M`, `32;${to}M`]) await press(`\x1b[<${key}`);
    const column = () => Number(spot(`${gone.split("/").at(-1)} is`).split(";")[0]);
    const was = column();
    chats[gone].state = "todo";
    guri.onRefresh("GET /board");
    await until(() => column() < was, seen);
    await press(`\x1b[<0;${to}m`);
    await Bun.sleep(200);
  }
  await leave("tea", "milk", "guri/emilia/bread");
  await inOrder("milk is bought", "tea is bought", "salt is bought");
  await sees("◉ By hand");
  await leave("milk", "tea", "guri/emilia/tea");
  await inOrder("milk is bought", "salt is bought");
});
