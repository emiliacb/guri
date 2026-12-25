/** The work of the agents at the right of the page, with the mouse and with the keys. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addTasks, createGateway, until } from "../setup.js";

const guri = createGateway();
const { click, close, errors, gone, has, login, open, opens, press, value, write } = createBrowser(guri);
const at = Date.now();
const prices = { id: 77, failed: false, text: "Which price do people see first?", questions: [
  { text: "Which price do people see first?", why: "It changes the order of the page.", many: false, options: [{ title: "Month", note: "What most pages do" }, { title: "Year" }] },
  { text: "Which plans go in?", many: true, options: [{ title: "Free" }, { title: "Team" }] },
] };
const tasks = {};
let answers;

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  answers = addTasks(guri, tasks);
  await open();
  await login();
  await write("#sales");
  await opens("#sales");
}, 30_000);
afterAll(close);

/** Opens the tasks, each one with its card in #sales. */
function work(all) {
  for (const [name, task] of Object.entries(all)) {
    const path = `${task.agent}/emilia/${name}`;
    tasks[path] = { by: "guri", from: guri.channelId("sales"), step: "", since: at, waits: [], result: "", ...task };
    const child = guri.exists(path) ? guri.channelId(path) : guri.create(path, "emilia", task.agent);
    guri.editChannel(child, { goal: `${name} is ready` });
  }
  guri.onChange();
}

test("the right sidebar is there while there is work, with each task in its part", async () => {
  await gone("#right");
  work({
    prices: { agent: "helper", state: "needs", needs: prices },
    header: { agent: "guri", state: "working", step: "Using bash", since: at - 65_000 },
    publish: { agent: "guri", state: "waiting", step: "After header" },
    texts: { agent: "guri", state: "done", result: "four lines" },
  });
  await has("#right .job", "Which price do people see first?");
  await has("#right .job .since", "1m 0");
  expect(await value('[...document.querySelectorAll("#right :is(h2, .job b, .status)")].map((one) => one.textContent)')).toEqual(["Needs attention", "prices", "Working now", "header", "Waiting", "publish", "Archived1"]);
});

test("a tab leaves the tasks of an agent, and the archived ones are opened", async () => {
  await click("#right .agent[title='The work of helper']");
  await gone("#right .job", "header");
  await click("#right .agent", "All");
  await click("#right .archive .open", "Archived");
  await has("#right .archive .job", "Goal met");
  await click("#right .archive .open", "Archived");
  await gone("#right .archive .job");
});

test("the keys choose a task and open it, and the tabs over them", async () => {
  await press("ArrowRight");
  await has("#right .job.chosen", "prices");
  await press("ArrowUp");
  await has("#right .agent.chosen", "All");
  expect(await value('getComputedStyle(document.querySelector("#right .agent.chosen")).boxShadow')).not.toBe("none");
  await press("ArrowDown");
  await press("ArrowDown");
  await has("#right .job.chosen", "header");
  await press("Enter");
  await opens("header");
  await click("#left .channel .open", "sales");
  await opens("#sales");
});

test("the one that works is stopped or archived in its row", async () => {
  await click("#right .job .open", "header");
  await click("#right .job.current [aria-label='What to do with it']");
  await has(".menu .item", "Stop it");
  await click(".menu .item", "Archive it");
  await until(() => answers.length === 1);
  expect(answers.pop()).toEqual({ channel: guri.channelId("guri/emilia/header") });
  expect(errors).toEqual([]);
});
