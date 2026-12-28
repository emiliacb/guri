/** The task that a message offers, and the switch of what finds it, in the page, on a phone, in the terminal and in the window. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { client, createGateway, until } from "../setup.js";
import { ESCAPE, createTerminal } from "../terminal.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, open, opens, press, still, value, write } = createBrowser(guri);
const terminal = createTerminal(guri);
const desktop = createDesktop(guri);
const soon = Date.now() + 2 * 86_400_000;
let ana, channel;

setDefaultTimeout(30_000);
const offers = (text, goal) => guri.dispatch({ channel, author: "ana", content: { text, offer: { to: "ana", goal, until: soon } } }).id;
const answerOf = (id) => guri.find("m.id = ?", id)[0].content.offer.answer;
const shot = async (name) => { if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/${name}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64")); };
async function inThemes(name) {
  for (const theme of process.env.SHOTS ? ["dark", "light"] : []) {
    await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
    await still();
    await shot(`${name}-${theme}`);
  }
}

beforeAll(async () => {
  ana = await client(guri).login("ana");
  guri.create("sales", "emilia"); // the terminal waits for it
  channel = guri.enter("@ana", "emilia");
  guri.dispatch({ channel, author: "emilia", content: { text: "Hi! Do we have the contract?" } });
  await open();
  await login();
  await write("@ana");
  await opens("ana");
}, 60_000);
afterAll(() => {
  terminal.screen?.kill();
  desktop.stop();
  return close();
});

test("on the page a task is a line with Add and Dismiss, and then the way to its chat", async () => {
  const id = offers("I will send you the contract on Friday", "Send you the contract");
  await has(".offer", "ana: Send you the contract · ");
  expect(await value('document.querySelectorAll(".opened").length')).toBe(0);
  await inThemes("page-offer");
  await click(".offer-act", "Add");
  await until(() => answerOf(id)?.accepted, "it is accepted");
  await has(".offer-go", "ana: Send you the contract");
  expect(await value('document.querySelectorAll(".opened").length')).toBe(0);
  await opens("ana");
  await inThemes("page-added");
  await click(".offer-go");
  await opens("send you the contract");
  await write("@ana");
  await opens("ana");
});

test("one that is dismissed goes away for both, and nobody is notified of any", async () => {
  const id = offers("I can call the bank too", "Call the bank");
  await has(".offer", "Call the bank");
  await ana.ask(`PUT /messages/${id}/offer`, { accept: false });
  await gone(".offer", "Call the bank");
  expect(guri.logOf("messages", id)).toEqual([]);
});

test("the options of the conversation say what it does and turn it off for what a person writes", async () => {
  await click('#header [aria-label="What to do with it"]');
  await click(".menu .item", "Task finder");
  await has(".explains", "nothing leaves it");
  expect(await value('(({ scrollWidth, clientWidth, offsetHeight }) => [scrollWidth <= clientWidth, offsetHeight > 40, getComputedStyle(document.querySelector(".menu .explains")).whiteSpace])(document.querySelector(".menu .explains"))')).toEqual([true, true, "pre-line"]); // all of it is read
  await inThemes("page-switch");
  await click(".menu .item", "Off");
  await until(() => !guri.offers.of(channel, "emilia")[0].on, "it is off");
  expect(guri.offers.of(channel, "ana")[0].on).toBe(true);
});

test("a phone has the same, large enough for a finger", async () => {
  offers("I will book the room", "Book the room");
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await has(".offer", "Book the room");
  expect(await value('Math.min(...[...document.querySelectorAll(".offer-act")].filter((one) => one.checkVisibility()).flatMap((one) => [one.offsetWidth, one.offsetHeight]))')).toBeGreaterThanOrEqual(44);
  await inThemes("phone-offer");
  await click('#header [aria-label="What to do with it"]');
  await click(".menu .item", "Task finder");
  await has(".explains", "nothing leaves it");
  await inThemes("phone-switch");
  expect(errors).toEqual([]);
});

test("in the terminal the keys and the mouse answer it", async () => {
  const [first, second] = [offers("I will write the summary", "Write the summary"), offers("And I will print it", "Print it")];
  await terminal.open();
  await terminal.press("@ana\r");
  await terminal.sees("ana: Print it · ");
  if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/terminal-offer.txt`, terminal.shown());
  await terminal.press("\x18", "d");
  await until(() => answerOf(second)?.accepted === false, "it is dismissed");
  await terminal.press(ESCAPE);
  await terminal.click("Add", { after: "ana: Write the summary" });
  await until(() => answerOf(first)?.accepted, "it is added");
  await terminal.sees("→ ana: Write the summary");

  const long = `Send ${"the contract and the invoice ".repeat(6)}to Rome`;
  const third = offers("I will send all of it", long);
  await terminal.sees("to Rome · ");
  if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/terminal-long.txt`, terminal.shown());
  await terminal.click("Dismiss", { after: "to Rome" });
  await until(() => answerOf(third)?.accepted === false, "what was read whole is dismissed");
});

test("in the window it has the same line", async () => {
  const id = offers("I will clean the kitchen", "Clean the kitchen");
  await desktop.open();
  await desktop.login();
  await desktop.press("ana");
  await desktop.sees("ana: Clean the kitchen · ");
  await desktop.press(`Add ${id}`);
  await until(() => answerOf(id)?.accepted, "it is added");
  await until(() => desktop.nodes().some(({ key }) => key === `task ${id}`), "the way to its chat");
});

test("in the three screens the offer of an agent says that it suggests to ask, and only who accepts it asks", async () => {
  const mine = guri.enter("@guri", "emilia");
  const id = guri.dispatch({ channel: mine, author: "emilia", content: { quiet: true, text: "I still miss the contract of ana", offer: { to: "ana", goal: "Send the signed contract", until: soon, offered: "guri" } } }).id;
  const says = "guri suggests asking ana: Send the signed contract";
  await cdp("Emulation.clearDeviceMetricsOverride");
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  for (let i = 0; i < 2; i++) await press("Escape"); // the menu of the phone
  await value('document.querySelector("textarea").focus()');
  await write("@guri");
  await opens("guri");
  await has(".offer", says);
  await inThemes("page-agent-offer");
  await desktop.press(`row ${mine}`);
  await desktop.sees(says);
  await terminal.press("\x0b", "@guri\r");
  await terminal.sees(says);
  if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/terminal-agent-offer.txt`, terminal.shown());
  await click(".offer-act", "Add");
  await until(() => answerOf(id)?.accepted, "it is added");
  expect(guri.chats.rowOf(answerOf(id).channel)).toMatchObject({ agent: "ana", by: "emilia" });
  await terminal.sees("→ ana: Send the signed contract");
});

test("what is written to who has not come in yet gets its task, which the three screens show and add", async () => {
  guri.saveAgent({ name: "nora", model: null, password: null });
  const emilia = await client(guri).login("emilia");
  const send = async (text) => (await emilia.ask("POST /messages", { channel: "@nora", text })).id;
  const offerOf = (id) => guri.find("m.id = ?", id)[0].content.offer;
  const added = async (id, to) => {
    await until(() => offerOf(id)?.answer?.accepted, "it is added");
    expect(guri.chats.rowOf(offerOf(id).answer.channel)).toMatchObject({ agent: to, by: "emilia" });
  };
  const first = await send("you need to get the price for Acme");
  await write("@nora");
  await opens("@nora");
  await has(".offer", "nora: Get the price for Acme");
  await click(".offer-act", "Add");
  await added(first, "nora");
  await has(".offer-go", "nora: Get the price for Acme");

  const second = await send("I will get the price for Globex");
  await desktop.press("@nora");
  await desktop.sees("emilia: Get the price for Globex");
  await desktop.press(`Add ${second}`);
  await added(second, "emilia");

  const third = await send("voy a conseguir el precio de Initech");
  await terminal.press("\x0b", "@nora\r");
  await terminal.sees("emilia: Conseguir el precio de Initech");
  await terminal.click("Add", { after: "Conseguir el precio de Initech" });
  await added(third, "emilia");
});
