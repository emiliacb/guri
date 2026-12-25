import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { addTasks, createGateway } from "../setup.js";

const guri = createGateway();
const desktop = createDesktop(guri);
const { focus, key, press, sees, shown, write } = desktop;
const tasks = {}; // what the gateway says of each channel, by its path
addTasks(guri, tasks);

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
