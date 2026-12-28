/** A conversation with thousands of messages in the window: only some of them are drawn, wherever the person is. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";

const N = 2_000;
const guri = createGateway();
const desktop = createDesktop(guri, undefined, ["1300", "800"]);
const { ask, shown } = desktop;
const drawn = () => desktop.nodes().filter(({ role }) => role === "article").length;
const numbers = () => [...shown().matchAll(/line (\d+)\./g)].map(([, n]) => Number(n));
const wheel = async (by) => {
  await ask({ do: "wheel", x: 650, y: 400, by });
  await ask({});
};

setDefaultTimeout(120_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  const channel = guri.channelId("sales");
  const insert = guri.db.query("INSERT INTO messages (at, channel, author, content) VALUES (?, ?, 'emilia', jsonb(?))");
  guri.db.transaction(() => { for (let i = 0; i < N; i++) insert.run(Date.now() - (N - i) * 60_000, channel, JSON.stringify({ text: `line ${i}.` })); })();
  await desktop.open();
  await desktop.login();
  await until(async () => (await ask({}), shown().includes("sales")), "the sidebar");
  await desktop.press("#sales");
  await until(async () => (await ask({}), drawn() > 100), "the conversation", 30_000);
}, 60_000);
afterAll(() => desktop.close());

test("going up, the older ones are asked for and drawn, and never more than some of them", async () => {
  expect(drawn()).toBeLessThanOrEqual(150);
  for (let i = 0; i < 400 && Math.min(...numbers()) > N - 900; i++) await wheel(3_000);
  expect(Math.min(...numbers())).toBeLessThanOrEqual(N - 900);
  expect(drawn()).toBeLessThanOrEqual(300);
  expect(Math.max(...numbers())).toBeLessThan(N - 1);
});

test("going down, the end comes back, and a new one is seen there", async () => {
  for (let i = 0; i < 600 && !numbers().includes(N - 1); i++) await wheel(-3_000);
  expect(numbers()).toContain(N - 1);
  for (let i = 0; i < 5; i++) await wheel(-3_000);
  guri.send("one more", { channel: "sales", author: "emilia" });
  await until(async () => (await ask({}), shown().includes("one more")), "the new one");
  expect(drawn()).toBeLessThanOrEqual(300);
});
