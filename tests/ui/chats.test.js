/** A chat from when it is asked for until it is done, in the terminal and with the real gateway. */
import { afterAll, beforeAll, setDefaultTimeout, test } from "bun:test";
import { chatWith, createGateway, provider, settle, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
const { click, press, sees } = terminal;
const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
const questions = [{ text: "Which price do people see first?", options: [{ title: "Month" }, { title: "Year" }] }];

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  await terminal.open();
});
afterAll(() => terminal.screen.kill());

test("it asks, the person answers with a click, and what it sends is in the conversation", async () => {
  provider.at = {
    sales: [[chatWith({ name: "prices page", goal: "the page has the prices", text: "make it" }), chatWith({ name: "header", goal: "there is a header", text: "make it" })], "On its way", "All of it is there"],
    "guri/emilia/prices page": [[call("chat/ask", { questions })], "I asked it", [call("POST /messages", { channel: "sales", text: "in prices.html" }), call("chat/done", { result: "in prices.html" })], "ok"],
    "guri/emilia/header": [[call("chat/done", { result: "in header.html" })], "ok"],
  };
  await press("#sales\r", "@guri make the pages\r");
  await sees("prices page, header * ▾");
  await click("Board");
  await sees("Blocked");
  await click("prices page", { after: "Blocked" });
  await sees("Goal: the page has the prices");
  await click("Month");
  await until(() => guri.find("c.path = 'guri/emilia/prices page'").some(({ content }) => content.text?.includes("Month")));
  await settle(guri);
  await sees("Goal met");
  await click("Asked in #sales");
  await sees("prices page, header ▾");
  await sees("All of it is there");
  await sees("in prices.html");
});
