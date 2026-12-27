import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { addChats, createGateway, until } from "../setup.js";

const guri = createGateway();
const desktop = createDesktop(guri);
const { focus, key, press, said, sees, shown, write } = desktop;
const chats = {}; // what the gateway says of each channel, by its path
const called = addChats(guri, chats);

/** A chat as the gateway says it. */
function put(name, chat) {
  const path = name.replace("@guri/", "guri/emilia/");
  chats[path] = { agent: "guri", by: "emilia", from: guri.channelId("sales"), step: "", since: Date.now(), waits: [], ...chats[path], ...chat };
  guri.onChange();
}
const question = (text, more) => ({ text, why: "", many: false, options: [{ title: "Month", note: "What most do" }, { title: "Year" }], ...more });

beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.join("@guri", "emilia");
  for (const name of ["prices", "texts", "photos"]) guri.channelId(`guri/emilia/${name}`);
  guri.editChannel(guri.channelId("guri/emilia/photos"), { goal: "six photos" }, "emilia");
  await desktop.open();
  await desktop.login();
  await sees("sales");
});
afterAll(() => desktop.stop());

test("a part without chats is not at the right", () => {
  expect(shown()).not.toContain("Needs attention");
});

test("each chat is in its part, and not at the left", async () => {
  put("@guri/prices", { state: "needs", needs: { id: 7, text: "**Which** price?", questions: [question("Which price?"), question("Which ones?", { many: true, why: "It changes the page." })] } });
  put("@guri/texts", { state: "working", step: "Reading the notes" });
  put("@guri/photos", { state: "archived", result: "six" });
  await sees("Reading the notes");
  for (const title of ["Agents", "Which price?", "Archived"]) expect(shown()).toContain(title);
  expect(shown()).not.toContain("photos");
  await press("work archived");
  await sees("Goal met, archived");
  put("@guri/photos", { state: "done" });
  await until(() => shown().includes("Done") && !shown().includes("Archived"));
  await press("agent guri");
  expect(shown()).toContain("Which price?");
  await press("agent all");
});

test("the buttons of the sidebars are the first and the last of the header, also when they are hidden", async () => {
  const labels = () => { const { in: all } = desktop.nodes().find((node) => node.key === "header"); return [all[0].in.at(-1).label, all.at(-1).in.at(-1).label]; };
  for (const [now, next] of [["Hide", "Show"], ["Show", "Hide"]]) {
    expect(labels()).toEqual([`${now} the left sidebar`, `${now} the right sidebar`]);
    for (const where of ["left", "right"]) await press(`${now} the ${where} sidebar`);
    await until(() => labels().every((label) => label.startsWith(next)));
  }
});

test("in a narrow window the right sidebar is over the conversation until Escape", async () => {
  const isSeen = () => desktop.nodes().some((node) => node.label === "Hide the right sidebar");
  await desktop.hear({ width: 1000 });
  await until(() => !isSeen());
  await press("Show the right sidebar");
  await until(isSeen);
  await key("escape");
  await until(() => !isSeen());
  await desktop.hear({ width: 1440 });
  await until(isSeen);
});

test("a sidebar that is hidden is seen while it has the keys", async () => {
  const label = () => desktop.nodes().find(({ key: name }) => name === "header").in[0].in.at(-1).label;
  await press("Hide the left sidebar");
  await desktop.hear({ act: ["enter", "left"] });
  await until(() => label() === "Hide the left sidebar");
  await key("escape");
  await until(() => label() === "Show the left sidebar");
  await press("Show the left sidebar");
});

test("a chat at the right cannot get another name there, and the keys go on", async () => {
  const id = guri.channelId("guri/emilia/texts");
  await desktop.hear({ act: ["options", id, undefined, "right"], x: 9, y: 9 });
  await sees("Notify me of");
  expect(shown()).not.toContain("Rename…");
  await key("escape");
  await desktop.hear({ act: ["enter", "right"] });
  await key("down");
  await desktop.hear({ act: ["press", "ctrl+r"] });
  expect(shown()).toContain("Reading the notes");
  await key("escape");
  await desktop.hear({ act: ["focus", "draft"] });
  await write("still here");
  expect(desktop.text("draft")).toBe("still here");
  desktop.state.window.write("draft", "");
  await desktop.hear({ typed: "draft", text: "", before: 0, n: 99 });
});

test("the options that the keys open are beside the chat", async () => {
  await desktop.hear({ act: ["enter", "right"] });
  await key("down"); // who the work is of
  await key("down");
  await desktop.hear({ act: ["press", "ctrl+o"] });
  await sees("Notify me of");
  const { over } = desktop.nodes().find((node) => node.key === "menu");
  expect(desktop.nodes().map((node) => node.key)).toContain(over.key);
  await key("escape");
  await desktop.hear({ act: ["focus", "draft"] });
});

test("a question is answered with the numbers, and the answers go together at the end", async () => {
  await press("prices: Which price?");
  await sees("1 of 2");
  expect(shown()).toContain("guri asks");
  await key("2");
  await sees("It changes the page.");
  expect(called).toEqual([]);
  await key("1");
  await key("2");
  await press("question Send");
  await until(() => called.length);
  expect(called.pop()).toEqual({ id: 7, answers: ["Year", ["Month", "Year"]] });
});

test("an answer can be written, and a question can be skipped", async () => {
  put("@guri/prices", { needs: { id: 8, text: "Which price?", questions: [question("Which price?"), question("And then?", { options: [] })] } });
  await sees("Which price?");
  await until(() => focus() === "draft");
  await until(() => desktop.nodes().some((node) => node.key === "answer 2"));
  await key("down");
  await until(() => said("reveal") === "answer 2");
  await write("the cheap one");
  await key("enter");
  await sees("And then?");
  await press("question Skip");
  await until(() => called.length);
  expect(called.pop().answers).toEqual(["the cheap one", null]);
});

test("the ones that were asked for together are one line, which opens the list of them", async () => {
  const channel = guri.channelId("sales");
  for (const name of ["prices", "texts", "photos"]) guri.dispatch({ channel, author: "guri", content: { text: "opened a chat", child: guri.channelId(`guri/emilia/${name}`) } });
  await press("#sales");
  await press("prices, texts and 1 more, waits for you");
  await press("texts: Working now");
  await sees("Asked in #sales");
});

test("one that is over says so, and how to open it again", async () => {
  await press("work done");
  await press("photos: Goal met");
  await sees("Goal met: six photos");
  expect(desktop.nodes().find((node) => node.key === "draft").hint).toBe("Write to open it again");
});

test("a channel inside the conversation with an agent asks for its goal", async () => {
  await press("search");
  await write("@guri/menu");
  await key("enter");
  await sees("The goal of @guri/menu");
  expect(guri.exists("guri/emilia/menu")).toBe(false);
  await write("the menu is chosen");
  await key("enter");
  await until(() => guri.exists("guri/emilia/menu"));
  expect(guri.chats.has(guri.channelId("guri/emilia/menu"))).toBe(true);
});

test("every row of a part says how high it is, which is how the program knows where the next part goes", async () => {
  await desktop.hear({ width: 1440 });
  const parts = Object.entries(desktop.parts).filter(([name]) => name.startsWith("body "));
  expect(parts.map(([name]) => name)).toContain("body agents");
  for (const [name, { in: rows }] of parts) for (const row of rows) expect(row.h, `${name}: ${row.key}`).toBeGreaterThan(0);
  const groups = desktop.nodes().filter(({ t, open }) => t === "group" && open);
  for (const { front, rows } of groups) expect(rows).toEqual(desktop.parts[`body ${front}`].in.map(({ h }) => h));
});
