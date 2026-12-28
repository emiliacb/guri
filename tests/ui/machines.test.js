/** What the screens show of the machines of the agents. The words are in tests/unit/machines.test.js. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addPlugin, createData, createGateway, provider, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const dir = createData();
let list = [];
globalThis.machinesForScreens = () => list;
addPlugin(dir, "machines", "export const machines = () => globalThis.machinesForScreens();", { "agent/machines": "machines" });
const guri = createGateway(dir);
const terminal = createTerminal(guri);
const browser = createBrowser(guri);

/** What the machine of guri does for emilia in #terminal. */
function does(state, more) {
  list = [{ bot: "guri", channel: guri.channelId("terminal"), person: "emilia", state, at: Date.now(), ...more }];
  return guri.call("agent/machines/refresh");
}

beforeAll(async () => {
  guri.create("sales", "emilia");
  await terminal.open();
  await terminal.press("#terminal\r");
}, 30_000);

afterAll(async () => {
  terminal.screen.kill();
  await browser.close();
  guri.close();
});

test("the terminal says what a machine does in the place of the work, and over the field without it", async () => {
  const { press, sees, shown } = terminal;
  await until(() => !shown().includes("Message…"));
  expect(shown()).not.toContain("computer");
  const answer = Promise.withResolvers();
  provider.answers = [answer.promise];
  await does("starting");
  await sees("Starting the computer of guri for this channel · 1s"); // nobody works, and it counts
  expect(shown()).not.toContain("Esc stops it");
  await press("@guri hello\r");
  await until(() => /Starting the computer of guri for this channel · \ds · Esc stops it/.test(shown()));
  expect(shown().match(/Starting the computer/g)).toHaveLength(1);
  await does("on");
  await sees("thinking");
  answer.resolve("the answer");
  await sees("the answer");
  expect(shown()).not.toContain("computer");
  await does("asleep");
  await sees("The computer of guri is asleep. It wakes up when it has to run something");
  await does("waking");
  await sees("Waking up the computer of guri · ");
  await does("failed", { text: "there is no\x1b[2J money" });
  await sees("The computer of guri did not start: there is no money");
  await does("failed", { text: `${"the account cannot start one more ".repeat(6)}until somebody pays` });
  await sees("until somebody pays"); // all of the reason, however long
  await press("#sales\r");
  await until(() => !shown().includes("computer"));
  await press("#terminal\r");
}, 30_000);

test("the page says it in the same words and places", async () => {
  const { cdp, errors, login, open, opens, value, write } = browser;
  const text = () => value('document.querySelector("#thread").innerText');
  const says = (words) => until(async () => (await text()).includes(words), words);
  const quiet = () => value('(() => { const host = document.querySelector("#where .host"); return host.checkVisibility() ? host.ariaLabel : ""; })()');
  const marked = (mark) => until(() => value(`document.querySelector("#where .host").dataset.mark === "${mark}"`), `the button has the mark of ${mark}`);
  const shot = async (name) => { if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/${name}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64")); };
  await does("starting");
  guri.attention.setLevel("guri", guri.channelId("terminal"), "all"); // or its computer is only seen while a message names it
  await open();
  await login();
  await write("#terminal");
  await opens("#terminal");
  await until(async () => /^Starting the computer of guri for this channel · \d+s$/.test(await quiet()), "the words of the button");
  await marked("starting");
  expect(await text()).not.toContain("computer");
  const answer = Promise.withResolvers();
  provider.answers = [answer.promise];
  await write("@guri again");
  await until(() => value('/^Starting the computer of guri for this channel · \\d+s$/.test(document.querySelector(".work .doing")?.textContent)'), "it in the work");
  expect(await quiet()).toBe("");
  await shot("machine-starting");
  await does("on");
  await says("Thinking");
  answer.resolve("one more answer");
  await says("one more answer");
  expect(await text()).not.toContain("computer");
  await does("asleep");
  await until(async () => await quiet() === "The computer of guri is asleep. It wakes up when it has to run something", "asleep");
  await marked("asleep");
  expect(await text()).not.toContain("computer");
  await browser.click("#where .host");
  await browser.has(".menu .label", "asleep");
  await shot("machine-asleep");
  await browser.press("Escape");
  await browser.gone(".menu");
  await does("failed", { text: "there is no <b>money</b>" });
  await until(async () => await quiet() === "The computer of guri did not start: there is no <b>money</b>", "failed");
  await marked("failed");
  await write("#sales");
  await opens("#sales");
  await until(async () => await quiet() === "", "nothing of it in another channel");
  expect(errors).toEqual([]);
}, 60_000);
