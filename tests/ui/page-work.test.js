/** The work of the agents at the right of the page, with the mouse and with the keys. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addChats, createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, open, opens, press, value, write } = createBrowser(guri);
const at = Date.now();
const prices = { id: 77, failed: false, text: "Which price do people see first?", questions: [
  { text: "Which price do people see first?", why: "It changes the order of the page.", many: false, options: [{ title: "Month", note: "What most pages do" }, { title: "Year" }] },
  { text: "Which plans go in?", many: true, options: [{ title: "Free" }, { title: "Team" }] },
] };
const chats = {};
let answers;

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  answers = addChats(guri, chats);
  await open();
  await login();
  await write("#sales");
  await opens("#sales");
}, 30_000);
afterAll(close);

/** Opens the chats, each one with its card in #sales. */
function work(all) {
  for (const [name, chat] of Object.entries(all)) {
    const path = `${chat.agent}/emilia/${name}`;
    chats[path] = { by: "guri", from: guri.channelId("sales"), step: "", since: at, waits: [], ...chat };
    const isNew = !guri.exists(path);
    const child = guri.channelId(path);
    guri.editChannel(child, { goal: `${name} is ready` });
    if (isNew) guri.dispatch({ channel: guri.channelId("sales"), author: "guri", content: { text: "opened a chat", child } });
  }
  guri.onChange();
}

test("the right sidebar says that nothing needs the person, and then has each chat in its part", async () => {
  await has("#right", "No chats with a goal yet");
  work({
    prices: { agent: "helper", state: "needs", needs: prices },
    header: { agent: "guri", state: "working", step: "Using bash", since: at - 65_000 },
    publish: { agent: "guri", state: "todo", step: "After header" },
    texts: { agent: "guri", state: "done", result: "four lines" },
    days: { agent: "guri", state: "archived" },
  });
  await has("#right .job", "Which price do people see first?");
  await has("#right .job .since", "1m 0");
  expect(await value('[...document.querySelectorAll("#right :is(h2, .job b, .status)")].map((one) => one.textContent)')).toEqual(["Needs attention", "prices", "Working now", "header", "To do1", "Done1", "Archived1"]);
});

test("a tab leaves the chats of an agent, and the archived ones are opened", async () => {
  await click("#right .agent[title='The work of helper']");
  await gone("#right .job", "header");
  await click("#right .agent", "All");
  await click("#right .archive .open", "Archived");
  await has("#right .archive .job", "days");
  await click("#right .archive .open", "Archived");
  await gone("#right .archive .job");
});

test("the chat of an agent is over its chats, which stay when it is open", async () => {
  guri.dispatch({ channel: guri.channelId("helper/emilia"), author: "helper", content: { text: "the prices are in the page" } });
  await click("#right .agent[title='The work of helper']");
  await has("#right .chat-line b", "helper");
  await has("#right .chat-line small", "the prices are in the page");
  expect(await value('[...document.querySelectorAll("#right .chat-line :is(b, small)")].every((one) => one.clientWidth > 30)')).toBe(true);
  await click("#right .chat-line .open");
  await opens("helper");
  await has("#right .chat-line.current", "helper");
  await has("#left .current", "helper");
  await has("#right .job", "prices");
  await click("#right .agent", "All");
  await gone("#right .chat-line");
  await write("#sales");
  await opens("#sales");
});

test("the keys choose a chat and open it, and the tabs over them", async () => {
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

test("a question is answered with the keys, and it says why it is asked", async () => {
  await click("#right .job .open", "prices");
  await has("#question", "It changes the order of the page.");
  await has("#question", "1 of 2");
  expect(await value('getComputedStyle(document.querySelector("#question .option small")).whiteSpace')).toBe("normal"); // a long note goes on below
  await until(() => value('document.querySelector("#field").placeholder === "Or answer in your own words"'), "what to write");
  await press("2", "2");
  await has("#question h2", "Which plans go in?");
  await press("1", "1");
  await press("ArrowDown");
  await press("Enter", "\r");
  await has("#question .option[aria-pressed='true']", "Team");
  await press("ArrowDown");
  await press("Enter", "\r");
  await until(() => answers.length === 1);
  expect(answers.pop()).toEqual({ id: 77, answers: ["Year", ["Free", "Team"]] });
  await gone("#question");
});

test("a question is answered with the mouse, and with words", async () => {
  work({ prices: { agent: "helper", state: "needs", needs: { ...prices, id: 78 } } });
  await click("#question .option", "Month");
  await click("#question .button", "Back");
  await has("#question .option[aria-pressed='true']", "Month");
  await write("by week");
  await has("#question", "2 of 2");
  await click("#question .option", "Free");
  await click("#question .button", "Send");
  await until(() => answers.length === 1);
  expect(answers.pop()).toEqual({ id: 78, answers: ["by week", ["Free"]] });
});

test("a conversation has how many of its chats are done, and one line for each", async () => {
  await click("#goal .up", "Asked in #sales");
  await opens("#sales");
  await click(".message .together", "1 of 5 done");
  await has(".goal-line.needs", "Which price do people see first?");
  await has(".goal-line.done", "Goal met");
  await click(".message .together");
  await gone(".goal-line");
  await press("ArrowUp");
  await has(".goal-line.chosen", "days");
  await press("ArrowUp");
  await press("ArrowUp");
  await press("Enter", "\r");
  await opens("publish");
  await has("#goal", "Goal: publish is ready");
  await click("#right .job .open", "prices");
});

test("one that failed says it and how to go on", async () => {
  const text = "The page did not open";
  work({ prices: { agent: "helper", state: "needs", needs: { id: 79, failed: true, text, questions: [{ text, options: [{ title: "Try again" }, { title: "Archive and skip it" }] }] } } });
  await has("#question", "helper could not go on");
  await click("#question .option", "Try again");
  await until(() => answers.length === 1);
  expect(answers.pop()).toEqual({ id: 79, answers: ["Try again"] });
});

test("one that waits for a time says it, and nothing has to be done with it", async () => {
  work({ mail: { agent: "guri", state: "waiting", step: "Waiting until", until: new Date(2040, 0, 31, 9, 5).getTime() } });
  await click("#right .archive .open", "Waiting");
  await has("#right .job", "Waiting until 31 Jan");
  expect(await value('document.querySelector("#right").innerText.match(/Needs attention[^]*?Waiting/)[0].includes("mail")')).toBe(false);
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

test("the agents have the same air above and below at every width, and no line is over the folded chats", async () => {
  const air = () => value('(() => { const tabs = document.querySelector("#right .tabs").getBoundingClientRect(), agent = document.querySelector("#right .agent").getBoundingClientRect(); return [agent.top - tabs.top, tabs.bottom - parseFloat(getComputedStyle(document.querySelector("#right .tabs")).borderBottomWidth) - agent.bottom, getComputedStyle(document.querySelector("#right .archive")).borderTopWidth]; })()');
  for (const width of [1400, 900]) {
    await cdp("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await until(async () => JSON.stringify(await air()) === '[7,7,"0px"]', () => `the air at ${width}`);
  }
});
