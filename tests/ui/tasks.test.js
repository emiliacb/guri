/** A task from when it is asked for until it is done, in the terminal and with the real gateway. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createGateway, provider, settle, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
const { click, press, seen, sees } = terminal;
const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
const questions = [{ text: "Which price do people see first?", options: [{ title: "Month" }, { title: "Year" }] }];

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  await terminal.open();
});
afterAll(() => terminal.screen.kill());

test("it asks, the person answers with a click, and its result comes back to the conversation", async () => {
  provider.at = {
    sales: [[call("POST /tasks", { name: "prices page", goal: "the page has the prices", text: "make it" }), call("POST /tasks", { name: "header", goal: "there is a header", text: "make it" })], "On its way", "All of it is there"],
    "guri/emilia/prices page": [[call("task/ask", { questions })], "I asked it", [call("task/done", { result: "in prices.html" })], "ok"],
    "guri/emilia/header": [[call("task/done", { result: "in header.html" })], "ok"],
  };
  await press("#sales\r", "@guri make the pages\r");
  await sees("1 of 2 done");
  await click("Board");
  await sees("Needs attention");
  await click("prices page", { after: "Needs attention" });
  await sees("Goal: the page has the prices");
  await click("Month");
  await until(() => guri.find("c.path = 'guri/emilia/prices page'").some(({ content }) => content.text?.includes("Month")));
  await settle(guri);
  await sees("Goal met, archived");
  await click("Asked in #sales");
  await sees("All done");
  await sees("All of it is there");
  expect(seen()).not.toContain("prices.html"); // it is for the agent, who says it in its own words
});
