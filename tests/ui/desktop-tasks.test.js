import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { addTasks, createGateway, until } from "../setup.js";

const guri = createGateway();
const desktop = createDesktop(guri);
const { focus, key, press, sees, shown, write } = desktop;
const tasks = {}; // what the gateway says of each channel, by its path
const called = addTasks(guri, tasks);

/** A task as the gateway says it. */
function put(name, task) {
  const path = name.replace("@guri/", "guri/emilia/");
  tasks[path] = { agent: "guri", by: "emilia", from: guri.channelId("sales"), step: "", since: Date.now(), waits: [], result: "", ...tasks[path], ...task };
  guri.onChange();
}
const question = (text, more) => ({ text, why: "", many: false, options: [{ title: "Month", note: "What most do" }, { title: "Year" }], ...more });

beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.join("@guri", "emilia");
  for (const name of ["prices", "texts", "photos"]) guri.create(`guri/emilia/${name}`, "emilia");
  guri.editChannel(guri.channelId("guri/emilia/photos"), { goal: "six photos" }, "emilia");
  await desktop.open();
  await desktop.login();
  await sees("sales");
});
afterAll(() => desktop.stop());

test("the right says what it is for while there is nothing", () => {
  expect(shown()).toContain("Nothing needs you.");
  expect(shown()).toContain("When you ask an agent for something, you follow it here");
});

test("each task is in its part, and not at the left", async () => {
  put("@guri/prices", { state: "needs", needs: { id: 7, text: "**Which** price?", questions: [question("Which price?"), question("Which ones?", { many: true, why: "It changes the page." })] } });
  put("@guri/texts", { state: "working", step: "Reading the notes" });
  put("@guri/photos", { state: "done", result: "six" });
  await sees("Reading the notes");
  for (const title of ["Needs attention", "Which price?", "Working now", "Archived"]) expect(shown()).toContain(title);
  expect(shown()).not.toContain("photos");
  await press("work archived");
  await sees("Goal met");
  await press("agent guri");
  expect(shown()).toContain("Which price?");
  await press("agent all");
});

test("a task at the right cannot get another name there, and the keys go on", async () => {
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
  await write("the cheap one");
  await key("enter");
  await sees("And then?");
  await press("question Skip");
  await until(() => called.length);
  expect(called.pop().answers).toEqual(["the cheap one", null]);
});

test("the ones that were asked for together say how many are done", async () => {
  const channel = guri.channelId("sales");
  for (const name of ["prices", "texts", "photos"]) guri.dispatch({ channel, author: "guri", content: { text: "opened a task", child: guri.channelId(`guri/emilia/${name}`) } });
  await press("#sales");
  await press("1 of 3 done");
  await press("texts: Working now");
  await sees("Asked in #sales");
});

test("one that is over says so, and how to open it again", async () => {
  await press("photos: Goal met");
  await sees("Goal met, archived: six photos");
  expect(desktop.nodes().find((node) => node.key === "draft").hint).toBe("Write to open it again");
});
