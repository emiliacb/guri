/** Answering one message in the window. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const desktop = createDesktop(guri);
const { key, nodes, press, said, sees, shown, write } = desktop;
const quoteOf = (text) => guri.find("m.content ->> '$.text' = ?", text)[0]?.content.quote;
const bar = () => nodes().some(({ label }) => label === "Do not quote it");
let plan;

beforeAll(async () => {
  const channel = guri.create("sales", "emilia");
  guri.join("sales", "ana");
  plan = guri.dispatch({ channel, author: "ana", content: { text: "the **plan** is ready" } }).id;
  for (let i = 0; i < 200; i++) guri.dispatch({ channel, author: "ana", content: { text: `line ${i}` } });
  await desktop.open();
  await desktop.login();
  await sees("sales");
  await press("#sales");
  await sees("line 199");
});
afterAll(() => desktop.stop());

test("a message is quoted, and a click on the quote goes to it, also when it was not drawn", async () => {
  expect(shown()).not.toContain("the plan is ready");
  guri.send("remember it?", { channel: "sales", author: "ana", quote: plan });
  await sees("the plan is ready");
  const { id } = guri.find("m.content ->> '$.text' = 'remember it?'")[0];
  await press(`quoted ${id}`);
  await until(() => said("center") === `around message ${plan}`);
  await press(`quote ${plan}`);
  await until(bar);
  expect(desktop.focus()).toBe("draft");
  await write("yes");
  await key("enter");
  await until(() => quoteOf("yes") === plan);
  await until(() => !bar());
});

test("the keys do the same, and Escape, a Backspace or its button take the quote away", async () => {
  for (const leave of [() => key("escape"), () => key("backspace"), () => press("Do not quote it")]) {
    await key("ctrl+x");
    await key("q");
    await until(bar);
    await leave();
    await until(() => !bar());
  }
  await until(() => nodes().some(({ key: name, s }) => name === "value of place" && s === "sales"));
});

test("one that was taken back says so, and there is nowhere to go", async () => {
  guri.sql("UPDATE messages SET content = jsonb_remove(content, '$.text') WHERE id = ?", plan);
  guri.onChange({ id: plan, channel: guri.channelId("sales") });
  await sees("This message is not available");
  expect(nodes().some(({ key: name }) => /^quoted /.test(name ?? ""))).toBe(false);
});

test("a thread is opened with its first answer, and then from the message", async () => {
  const { id } = guri.find("m.content ->> '$.text' = 'line 199'")[0];
  await press(`thread ${id}`);
  await sees("Thread · ana ");
  await write("go on");
  await key("enter");
  await until(() => quoteOf("go on") === id);
  const there = () => until(() => said("title")?.includes("go on"), () => `the thread, and not ${said("title")}`);
  await there();
  await press(`quoted ${guri.find("m.content ->> '$.text' = 'go on'")[0].id}`);
  await until(() => said("center") === `around message ${id}`);
  await sees("1 answer");
  await press(`answers ${id}`);
  await there();
});
