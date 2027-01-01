/** A conversation with thousands of messages in the window: only some of them are drawn, wherever the person is. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { findProgram } from "../../plugins/desktop/window.js";
import { createGateway, until } from "../setup.js";

const N = 2_000;
const isBuilt = Boolean(findProgram());
const check = test.skipIf(!isBuilt);
const guri = createGateway();
const desktop = createDesktop(guri, undefined, ["1300", "800"]);
const { ask, shown } = desktop;
const drawn = () => desktop.nodes().filter(({ role }) => role === "article").length;
const numbers = () => [...shown().matchAll(/line (\d+)\./g)].map(([, n]) => Number(n));
const wheel = async (by) => {
  await ask({ do: "wheel", x: 650, y: 400, by });
  await ask({});
};

setDefaultTimeout(600_000); // without a graphics card each place takes up to some seconds
beforeAll(async () => {
  if (!isBuilt) return;
  guri.create("sales", "emilia");
  const channel = guri.channelId("sales");
  const insert = guri.db.query("INSERT INTO messages (at, channel, author, content) VALUES (?, ?, 'emilia', jsonb(?))");
  guri.db.transaction(() => { for (let i = 0; i < N; i++) insert.run(Date.now() - (N - i) * 60_000, channel, JSON.stringify({ text: `line ${i}.` })); })();
  await desktop.open();
  await desktop.login();
  await until(async () => (await ask({}), shown().includes("sales")), "the sidebar");
  await desktop.press("#sales");
  await until(async () => (await ask({}), drawn() > 100), "the conversation", 30_000);
});
afterAll(() => desktop.close());

check("going up, the older ones are asked for and drawn, and never more than some of them", async () => {
  expect(drawn()).toBeLessThanOrEqual(150);
  for (let i = 0; i < 400 && Math.min(...numbers()) > N - 900; i++) await wheel(3_000);
  expect(Math.min(...numbers())).toBeLessThanOrEqual(N - 900);
  expect(drawn()).toBeLessThanOrEqual(300);
  expect(Math.max(...numbers())).toBeLessThan(N - 1);
});

/** Where each message that is drawn is, by its number. */
async function places() {
  const at = new Map();
  const walk = ({ bounds, name, children = [] }) => {
    const [, line] = /^line (\d+)\.$/.exec(name ?? "") ?? [];
    if (line) at.set(Number(line), bounds[1]);
    children.forEach(walk);
  };
  const { tree } = await ask({ tree: true });
  [tree].flat().forEach(walk);
  return at;
}

check("what is read stays where it is when more are drawn above it", async () => {
  const seen = (at) => [...at].find(([, y]) => y > 100 && y < 300);
  let before = await places();
  for (let i = 0; i < 200 && seen(before)[0] > Math.min(...before.keys()) + 75; i++) { // in the older half of what is drawn, which stays when more are drawn above
    await wheel(500);
    before = await places();
  }
  const [line, y] = seen(before);
  await desktop.hear({ act: ["before"] });
  await until(async () => (await ask({}), Math.min(...(await places()).keys()) < Math.min(...before.keys())), "the older ones", 60_000);
  expect(Math.round((await places()).get(line))).toBe(Math.round(y));
});

/** Turns the wheel, and after each turn a message that was seen has to be where the wheel left it. */
async function reads(by, isOver) {
  const jumps = [];
  let before = await places();
  for (let i = 0; i < 90 && !isOver(before); i++) {
    const [line, y] = [...before].find(([, at]) => at > 250 && at < 450) ?? [];
    await wheel(by);
    before = await places();
    const moved = Math.round(before.get(line) - y);
    if (Math.abs(moved) !== Math.abs(by)) jumps.push([i, line, moved]);
  }
  return jumps;
}

check("nothing jumps with the wheel going up, also when more are drawn and asked for", async () => {
  for (let i = 0; i < 200 && !(await places()).has(N - 1); i++) await wheel(-3_000);
  expect(await reads(200, (at) => Math.min(...at.keys()) < N - 1_000)).toEqual([]);
});

check("nor going down", async () => {
  expect(await reads(-200, (at) => at.has(N - 20))).toEqual([]);
});

check("going down, the end comes back, and a new one is seen there", async () => {
  for (let i = 0; i < 600 && !numbers().includes(N - 1); i++) await wheel(-3_000);
  expect(numbers()).toContain(N - 1);
  for (let i = 0; i < 5; i++) await wheel(-3_000);
  guri.send("one more", { channel: "sales", author: "emilia" });
  await until(async () => (await ask({}), shown().includes("one more")), "the new one");
  expect(drawn()).toBeLessThanOrEqual(300);
});

check("the field keeps the keys while the conversation goes up by them", async () => {
  guri.create("ideas", "emilia");
  for (let i = 0; i < 60; i++) guri.send(`idea ${i}.`, { channel: "ideas", author: "emilia" });
  await until(async () => (await ask({}), shown().includes("ideas")), "the sidebar");
  await desktop.press("#ideas");
  await desktop.hear({ act: ["focus", "draft"] });
  await until(async () => (await ask({}), shown().includes("idea 59.")), "the conversation");
  await desktop.key("pageup");
  await desktop.key("pageup");
  await until(async () => (await ask({}), shown().includes("Latest messages")), "what is above");
  await desktop.write("still here");
  await desktop.key("enter");
  await until(() => guri.db.query("SELECT 1 FROM messages WHERE content ->> 'text' = 'still here'").get(), "the message");
});
