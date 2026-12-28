/** Changing a message in the terminal, with the keys and with the mouse. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createGateway, until } from "../setup.js";
import { DOWN, ESCAPE, UP, createTerminal } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
const { click, press, seen, sees } = terminal;
const PICK = "\x18";
const inside = {};
const textOf = (id) => guri.find("m.id = ?", id)[0].content.text;

setDefaultTimeout(20_000);
beforeAll(async () => {
  inside.sales = guri.create("sales", "emilia");
  guri.create("wiki", "emilia");
  inside.wiki = guri.create("wiki/meals", "emilia");
  inside.first = guri.dispatch({ channel: inside.sales, author: "guri", content: { text: "the price is 10" } }).id;
  inside.last = guri.dispatch({ channel: inside.sales, author: "emilia", content: { text: "it is for the page" } }).id;
  inside.part = guri.dispatch({ channel: inside.wiki, author: "emilia", content: { text: "Eat fish" } }).id;
  await terminal.open();
});
afterAll(() => terminal.screen.kill());

test("with the keys: Ctrl+X takes them to the messages, and what was being written comes back after", async () => {
  await press("#sales\r");
  await sees("the price is 10");
  await press("a draft", PICK);
  await sees("Enter changes it · c copies it · q quotes it · Escape goes back");
  await press(UP, "\r");
  await sees("Changing what guri wrote · Enter saves · Escape leaves it as it was");
  await press(" euros\r");
  await sees("edited by emilia");
  await sees("a draft");
  expect(textOf(inside.first)).toBe("the price is 10 euros");
  await press("\x15", PICK, UP, "e");
  await sees("Changing what");
  await press("!!", ESCAPE);
  await until(() => !seen().includes("!!"));
  expect(textOf(inside.first)).toBe("the price is 10 euros");
});

test("with the mouse: a click on a message says what can be done with it", async () => {
  await click("it is for the page");
  await click("Edit", { after: "it is for the page" });
  await sees("Changing what you wrote");
  await press("s");
  await click("Enter saves");
  await until(() => textOf(inside.last) === "it is for the pages");
  await click("it is for the pages");
  await sees("Edit · Copy");
  await press("hello");
  await sees("hello");
  await until(() => !seen().includes("Edit · Copy"));
  await press("\x15");
});

test("who is late sees what the other one wrote, keeps the text and can save it again", async () => {
  await press(PICK, UP, "\r");
  await sees("Changing what guri wrote");
  guri.edit(guri.find("m.id = ?", inside.first)[0], { text: "the price is 12", from: 2, by: "guri" });
  await sees("the price is 12");
  await press(" a month\r");
  await sees("guri changed it before you");
  expect(textOf(inside.first)).toBe("the price is 12");
  await sees("10 euros a month");
  await press("\r");
  await until(() => textOf(inside.first) === "the price is 10 euros a month");
});

test("going to another channel leaves the message as it was", async () => {
  await press("a draft", PICK, UP, "\r");
  await sees("Changing what guri wrote");
  await press(" of wood");
  await click("#terminal");
  await until(() => !seen().includes("of wood") && seen().split("\n").at(-1).includes("a draft"));
  expect(seen()).not.toContain("Changing what");
  expect(textOf(inside.first)).toBe("the price is 10 euros a month");
  await press("\x15#sales\r");
  await sees("the price is 10");
  await press(PICK, UP, "\r");
  await sees("of wood"); // it waited there
  await press(ESCAPE);
  await until(() => !seen().includes("of wood"));
  await press(PICK, UP, "\r");
  await sees("Changing what guri wrote");
  expect(seen()).not.toContain("of wood");
  await press(ESCAPE);
});

test("a page is changed where it is read, and what was being written comes back after", async () => {
  await press("\x15");
  await press("#wiki/meals\r");
  await sees("Eat fish");
  await click("Edit");
  await sees("Writing Meals");
  await press(" and rice\r");
  await sees("Eat fish and rice");
  await sees("Edited and verified by emilia, ");
  await until(async () => { await press(DOWN); return seen().includes("Enter edits"); });
  await press("\r");
  await sees("Writing Meals");
  await press("\x15\r");
  await sees("Nothing here yet");
  await click("Edit");
  await sees("Writing Meals");
  await press("Eat fish and rice\r");
  await sees("Eat fish and rice");
  await until(() => !seen().includes("Writing Meals"));
  expect(textOf(inside.part)).toBe("Eat fish and rice");
});

test("a page that is open has what somebody else saves in it, and what is being written there stays", async () => {
  const save = async (text) => {
    const { page } = await guri.call("GET /wiki", { channel: inside.wiki }, { person: "emilia" });
    await guri.call("PATCH /wiki/pages", { channel: inside.wiki, text, from: page.body.from }, { person: "emilia" });
  };
  await save("Eat meat");
  await sees("Eat meat");
  await click("Edit");
  await sees("Writing Meals");
  await save("Buy bread\n\nEat meat"); // nothing is written yet
  await sees("Buy bread");
  await press(" and rice");
  await sees("Eat meat and rice");
  await save("Buy milk");
  await sees("Eat meat and rice");
  await press("\r");
  await sees("changed it before you");
  expect(textOf(inside.part)).toBe("Buy milk");
  await press("\r");
  await until(() => textOf(inside.part) === "Buy bread\n\nEat meat and rice");
});
