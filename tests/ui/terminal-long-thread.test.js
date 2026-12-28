/** A conversation with thousands of messages in the terminal: the person goes up to the older ones and comes back. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const N = 2_000;
const guri = createGateway();
const terminal = createTerminal(guri);
const { press, seen, sees } = terminal;
const [PAGE_UP, PAGE_DOWN] = ["\x1b[5~", "\x1b[6~"];
const numbers = () => [...seen().matchAll(/line (\d+)\./g)].map(([, n]) => Number(n));

setDefaultTimeout(120_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  const channel = guri.channelId("sales");
  const insert = guri.db.query("INSERT INTO messages (at, channel, author, content) VALUES (?, ?, 'emilia', jsonb(?))");
  guri.db.transaction(() => { for (let i = 0; i < N; i++) insert.run(Date.now() - (N - i) * 60_000, channel, JSON.stringify({ text: `line ${i}.` })); })();
  await terminal.open();
  await press("#sales\r");
  await sees(`line ${N - 1}.`);
}, 60_000);
afterAll(() => terminal.screen.kill());

test("going up, the older ones are asked for, without a jump, and the end is one click away", async () => {
  let last = N;
  for (let i = 0; i < 500 && last > N - 1_200; i++) {
    await press(PAGE_UP);
    await until(() => numbers()[0] < last, `above ${last}:\n${seen()}`);
    expect(last - numbers()[0]).toBeLessThan(30);
    last = numbers()[0];
  }
  expect(last).toBeLessThanOrEqual(N - 1_200);
  await sees("more below");
  await terminal.click("more below");
  await sees(`line ${N - 1}.`);
});

test("who writes from far up goes to the end", async () => {
  for (let i = 0; i < 500 && numbers().at(-1) > N - 300; i++) await press(PAGE_UP);
  await sees("more below");
  await press("sent from above\r");
  await sees("sent from above");
});

test("going down from far up, the end comes back", async () => {
  for (let i = 0; i < 80; i++) await press(PAGE_UP);
  let last = numbers().at(-1);
  for (let i = 0; i < 200 && last < N - 1; i++) {
    await press(PAGE_DOWN);
    await until(() => numbers().at(-1) > last, `below ${last}:\n${seen()}`);
    expect(numbers().at(-1) - last).toBeLessThan(30);
    last = numbers().at(-1);
  }
  expect(last).toBe(N - 1);
  for (let i = 0; i < 5; i++) await press(PAGE_DOWN); // what was sent is below
  guri.send("one more", { channel: "sales", author: "emilia" });
  await sees("one more");
});
