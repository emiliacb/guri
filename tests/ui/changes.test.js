/** What was changed before, in the terminal: of a message, of a channel and of an agent. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createGateway, until } from "../setup.js";
import { ESCAPE, LEFT, createTerminal } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
const { click, press, seen, sees } = terminal;
let sales;

setDefaultTimeout(20_000);
beforeAll(async () => {
  sales = guri.create("sales", "emilia");
  guri.create("quiet", "emilia");
  const { id } = guri.dispatch({ channel: sales, author: "guri", content: { text: "ten" } });
  const change = (text, from, by) => guri.edit(guri.find("m.id = ?", id)[0], { text, from, by });
  change("twelve", 1, "emilia");
  change("fifteen", 2, "guri");
  await terminal.open();
  await guri.call("PATCH /channels/:channel", { channel: String(sales), goal: "sell more" }, { person: "emilia" });
});
afterAll(() => terminal.screen.kill());

test("the changes of a message are its versions, and each one opens with a click or with Enter", async () => {
  await press("#sales\r");
  await sees("fifteen");
  await click("edited by guri");
  await sees("Changes of what guri wrote");
  await sees("guri changed the text");
  expect(seen()).not.toContain("twelve");
  await press("\r");
  await sees("− twelve");
  await sees("+ fifteen");
  await click("emilia changed the text");
  await sees("− ten");
  await press(ESCAPE);
  await until(() => !seen().includes("Changes of"));
  await press("\x18", "h");
  await sees("Changes of what guri wrote");
  await press(ESCAPE);
});

test("the ones of a channel are in its options, only if there is one", async () => {
  await click("…", { after: "#sales" });
  await sees("Changes");
  await click("Changes");
  await sees("Changes of #sales");
  await sees("emilia set the goal");
  await press("\r");
  await sees("It had nothing");
  await press(ESCAPE);
  await press("#quiet\r");
  await sees("#quiet");
  await click("…", { after: "#quiet" });
  await sees("Notify me of");
  await Bun.sleep(300);
  expect(seen()).not.toContain("Changes");
  await press(ESCAPE);
});

test("the private conversation of an agent has the ones of the agent", async () => {
  await guri.call("PATCH /agents/:name", { name: "guri", profile: "short answers" }, { person: "emilia" });
  await press("@guri\r");
  await sees("@guri  ");
  await press(LEFT, "\x0f");
  await sees("Changes");
  await click("Changes");
  await sees("Changes of @guri");
  await sees("emilia set the profile");
});

test("a page goes back to what it said before", async () => {
  const { join: channel } = await guri.call("POST /wiki/pages", { name: "plans", text: "The first one" }, { person: "emilia" });
  await guri.call("PATCH /wiki/pages", { channel, text: "The second one", from: (await guri.call("GET /wiki", { channel }, { person: "emilia" })).page.body.from }, { person: "emilia" });
  await press(ESCAPE, "#wiki/plans\r");
  await sees("The second one");
  await press("h");
  await sees("Changes of Plans");
  await press("\r");
  await sees("Restore what it said before");
  await press("r");
  await sees("The first one");
  await until(() => !seen().includes("Changes of"));
});
