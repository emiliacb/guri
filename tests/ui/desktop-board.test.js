/** The tasks as the gateway has them, from who opens one to its end. Only the model is not real. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { createGateway, provider, until } from "../setup.js";

const guri = createGateway();
const desktop = createDesktop(guri);
const { key, press, sees, shown, write } = desktop;
const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
const PAGE = "guri/emilia/page";
/** What the board has in a column. */
const inColumn = (title) => JSON.stringify(desktop.nodes().find((node) => node.key === `cards ${title}`) ?? "");

beforeAll(async () => {
  await desktop.open();
  await desktop.login();
  await sees("terminal");
  await press("#terminal");
});
afterAll(() => desktop.stop());

test("a task asks, is answered here, and ends", async () => {
  const wait = Promise.withResolvers();
  provider.at = {
    terminal: [[call("POST /tasks", { goal: "people can buy", text: "make it", name: "page" })], "on its way", "it is there"],
    [PAGE]: [[call("task/ask", { questions: [{ text: "Which price?", why: "It goes first.", options: [{ title: "Month" }, { title: "Year" }] }] })], "I asked", wait.promise, "ok"],
  };
  await write("@guri make the page");
  await key("enter");
  await sees("Which price?");
  await press("Board");
  await until(() => inColumn("Needs attention").includes("people can buy"));

  await press("page");
  await sees("It goes first.");
  await key("2");
  await until(() => !shown().includes("It goes first."));
  await sees("Year"); // the options are gone, so it is the answer
  await press("Board");
  await until(() => inColumn("Working now").includes("people can buy"));

  wait.resolve([call("task/done", { result: "in page.html" })]);
  await until(() => inColumn("Archived").includes("in page.html"));
  expect(inColumn("Working now")).not.toContain("people can buy");

  await key("ctrl+x");
  for (let i = 0; i < 3; i++) await key("up");
  await until(() => desktop.nodes().find((node) => node.key === "agent all").ring);
  await key("escape");
});

test("one that failed says what went wrong, and is skipped", async () => {
  provider.at = { terminal: [[call("POST /tasks", { goal: "it is out", text: "publish", name: "publish" })], "on its way", "well"], "guri/emilia/publish": [[call("task/failed", { why: "there is no server" })], "ok"] };
  await press("#terminal");
  await write("@guri publish it");
  await key("enter");
  await press("Board");
  await until(() => inColumn("Needs attention").includes("there is no server"));
  await press("publish");
  await sees("Try again");
  await sees("Archive and skip it");
  await sees("What waits for it goes on without it");
  await key("2");
  await press("Board");
  await until(() => inColumn("Archived").includes("publish"));
});
