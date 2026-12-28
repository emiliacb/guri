/** Subscribing an agent, or oneself, to a channel, in the three screens with the keys and with the mouse. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { DOWN, LEFT, createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const terminal = createTerminal(guri);
const desktop = createDesktop(guri);
const levels = () => guri.attention.agentsIn("sales");
const isNow = (level) => until(() => levels().helper === level, () => `${level}, and not ${levels().helper}`);
const isIn = (path) => until(() => guri.isIn("emilia", path), `emilia is in ${path}`);

/** A picture of the page, with SHOTS as the folder. */
async function shot(name) {
  if (!process.env.SHOTS) return;
  await browser.still();
  for (const theme of ["light", "dark"]) {
    await browser.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
    await Bun.sleep(250);
    await Bun.write(`${process.env.SHOTS}/${name}-${theme}.png`, Buffer.from((await browser.cdp("Page.captureScreenshot")).data, "base64"));
  }
}
const text = (name) => process.env.SHOTS && Bun.write(`${process.env.SHOTS}/${name}.txt`, terminal.seen());

beforeAll(async () => {
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.saveAgent({ name: "mine", model: "mine", password: null });
  guri.create("sales", "emilia");
  for (const path of ["web", "text", "window"]) guri.create(path, "ana");
  await terminal.open();
  await browser.open();
  await browser.login();
  await desktop.open();
  await desktop.login();
}, 30_000);
afterAll(async () => {
  terminal.screen.kill();
  desktop.stop();
  await browser.close();
});

test("in the browser an agent is subscribed with the mouse, and its level changed with the keys", async () => {
  const highlighted = () => browser.value('[...document.querySelectorAll(".menu [data-highlighted]")].at(-1)?.innerText.replace(/\\s+/g, " ").trim()');
  const chosen = (title) => until(async () => { await browser.press("ArrowDown"); return (await highlighted())?.startsWith(title); }, title);
  await browser.clickOn("#left .channel", "sales", "right");
  await browser.click(".menu .item", "People and agents");
  await browser.has(".menu .item", "@helper");
  expect(await browser.value('[...document.querySelectorAll(".menu .item")].find((one) => one.innerText.startsWith("@helper")).innerText')).toContain("Nothing");
  await browser.click(".menu .item", "@helper");
  await browser.has(".menu .item", "Only when named");
  await shot("web-agents");
  await browser.click(".menu .marked", "Only when named");
  await isNow("mentions");

  await browser.gone(".menu");
  await browser.clickOn("#left .channel", "sales", "right");
  await browser.has(".menu .item", "People and agents");
  await chosen("People and agents");
  await browser.press("ArrowRight");
  await chosen("@helper");
  await browser.press("ArrowRight");
  await browser.has(".menu .item", "All messages");
  await shot("web-level");
  await browser.press("Home");
  await browser.press("Enter", "\r");
  await isNow("all");
  await browser.gone(".menu");
});

test("in the terminal the same", async () => {
  await terminal.press("#sales\r", LEFT);
  await terminal.chooses("#sales");
  await terminal.press("\x0f");
  await terminal.sees("People and agents");
  await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes("People and agents"); });
  await terminal.press("\r");
  await terminal.sees("Only what is for me");
  text("terminal-agents");
  await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes("@helper"); });
  await terminal.press("\r");
  await terminal.sees("✓ All messages");
  text("terminal-level");
  await terminal.click("Nothing", { after: "Only when named" });
  await isNow("nothing");
});

test("in the window the same, and one that answers with the account of who asks cannot get everything", async () => {
  guri.call("PUT /channels/:channel/subscription", { channel: "sales", agent: "mine" }, { person: "emilia" });
  await desktop.press("#sales");
  await until(() => desktop.said("title") === "#sales");
  await desktop.press("channel options");
  await desktop.press("People and agents");
  await desktop.press("@mine");
  await desktop.sees("Only when named");
  expect(desktop.shown()).not.toContain("All messages");
  await desktop.key("escape");
  await desktop.press("channel options");
  await desktop.press("People and agents");
  await desktop.press("@helper");
  await desktop.press("All messages");
  await isNow("all");
});

test("in the same place another person is added, once, and who is there can be written to", async () => {
  const people = async (path) => [guri.saveAgent({ name: "bea", model: null, password: null }), guri.create(path, "emilia"), await until(() => guri.exists(path), path)];
  const isAdded = (name, path) => until(() => guri.isIn(name, path), `${name} is in ${path}`);
  await people("plans");
  await browser.clickOn("#left .channel", "plans", "right");
  await browser.click(".menu .item", "People and agents");
  await browser.has(".menu .item", "@bea");
  expect(await browser.value('[...document.querySelectorAll(".menu .item")].filter((one) => /^@/.test(one.innerText)).map((one) => one.innerText.replace(/\\s+/g, " ").trim())'))
    .toEqual(expect.arrayContaining(["@guri Only when named", "@emilia Only what is for me", "@ana Is not here", "@bea Is not here"]));
  await shot("web-people");
  await browser.click(".menu .item", "@ana");
  await browser.has(".menu .item", "Add to the channel");
  await shot("web-add");
  await browser.click(".menu .item", "Add to the channel");
  await isAdded("ana", "plans");
  await browser.gone(".menu");

  await terminal.press("#plans\r");
  await terminal.sees("emilia added ana.");
  await terminal.press(LEFT);
  await terminal.chooses("#plans");
  await terminal.press("\x0f");
  await terminal.sees("People and agents");
  await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes("People and agents"); });
  await terminal.press("\r");
  await terminal.sees("Is not here");
  text("terminal-people");
  await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes("@bea"); });
  await terminal.press("\r");
  await terminal.sees("Add to the channel");
  await terminal.press("\r");
  await isAdded("bea", "plans");

  await desktop.press("#plans");
  await until(() => desktop.said("title") === "#plans");
  await desktop.press("channel options");
  await desktop.press("People and agents");
  await desktop.press("@ana");
  await desktop.press("Write to ana");
  await until(() => desktop.said("title") === "@ana");
});

test("who made a private channel adds people to it in the same place", async () => {
  const isAdded = (name) => until(() => guri.isIn(name, "closed"), `${name} is in closed`);
  for (const name of ["bea", "leo"]) guri.saveAgent({ name, model: null, password: null });
  guri.create("closed", "emilia");
  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, closed: { private: true } } });
  guri.onChange();
  await browser.has("#left .channel", "closed");
  await browser.clickOn("#left .channel", "closed", "right");
  await browser.click(".menu .item", "People and agents");
  await browser.click(".menu .item", "@ana");
  await browser.click(".menu .item", "Add to the channel");
  await isAdded("ana");
  await browser.gone(".menu");

  await terminal.press("#closed\r");
  await terminal.sees("emilia added ana.");
  await terminal.press(LEFT);
  await terminal.chooses("#closed");
  await terminal.press("\x0f");
  await terminal.sees("People and agents");
  for (const [title, next] of [["People and agents", "@bea"], ["@bea", "Add to the channel"]]) {
    await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes(title); });
    await terminal.press("\r");
    await terminal.sees(next);
  }
  await terminal.press("\r");
  await isAdded("bea");

  await desktop.press("#closed");
  await until(() => desktop.said("title") === "#closed");
  await desktop.press("channel options");
  await desktop.press("People and agents");
  await desktop.press("@leo");
  await desktop.press("Add to the channel");
  await isAdded("leo");
});

test("in the same menus a person is taken out, and who looks leaves", async () => {
  const isOut = (name, path) => until(() => !guri.isIn(name, path), `${name} is out of ${path}`);
  for (const path of ["trips", "books", "music"]) guri.create(path, "emilia");
  guri.members.add(guri.channelId("trips"), "ana", { person: "emilia", by: "emilia" });
  await browser.write("#trips");
  await browser.opens("#trips");
  await browser.clickOn("#left .channel", "trips", "right");
  await browser.has(".menu .item", "Leave the channel");
  await shot("web-options");
  await browser.click(".menu .item", "People and agents");
  await browser.click(".menu .item", "@ana");
  await browser.has(".menu .item", "Take out of the channel");
  await shot("web-take-out");
  await browser.click(".menu .item", "Take out of the channel");
  await isOut("ana", "trips");
  await browser.has(".message .text", "emilia took ana out.");
  await shot("web-line");
  await browser.clickOn("#left .channel", "trips", "right");
  await browser.click(".menu .item", "Leave the channel");
  await isOut("emilia", "trips");
  await until(() => browser.value('![...document.querySelectorAll("#left .channel")].some((one) => one.innerText.includes("trips"))'), "it is not in the sidebar");

  await terminal.press("#books\r", LEFT);
  await terminal.chooses("#books");
  await terminal.press("\x0f");
  await terminal.sees("Leave the channel");
  await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes("Leave the channel"); });
  text("terminal-options");
  await terminal.press("\r");
  await isOut("emilia", "books");

  await desktop.press("#music");
  await until(() => desktop.said("title") === "#music");
  await desktop.press("channel options");
  await desktop.press("Leave the channel");
  await isOut("emilia", "music");
  await until(() => desktop.said("title") !== "#music");
});

test("leaving a private channel asks first, and the terminal shows its lock", async () => {
  const names = ["safe", "vault", "attic"];
  const isOut = (path) => until(() => !guri.isIn("emilia", path), `emilia is out of ${path}`);
  for (const path of names) {
    guri.create(path, "emilia");
    guri.members.add(guri.channelId(path), "ana", { person: "emilia", by: "emilia" });
  }
  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, ...Object.fromEntries(names.map((path) => [path, { private: true }])) } });
  guri.onChange();
  await terminal.sees("🔒"); // the screens know of it now
  await browser.has("#left .channel", "safe");
  await browser.clickOn("#left .channel", "safe", "right");
  await browser.click(".menu .item", "Leave the channel");
  await browser.has(".menu .item", "Leave: you cannot come back alone");
  await shot("web-private");
  expect(guri.isIn("emilia", "safe")).toBe(true);
  await browser.click(".menu .item", "Leave: you cannot come back alone");
  await isOut("safe");

  await terminal.press("#vault\r", LEFT);
  await terminal.chooses("#vault");
  expect(terminal.chosen()).toContain("🔒");
  await terminal.press("\x0f");
  await terminal.sees("Leave the channel");
  await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes("Leave the channel"); });
  await terminal.press("\r");
  await terminal.sees("Leave: you cannot come back alone");
  text("terminal-private");
  await terminal.press("\r");
  await isOut("vault");

  await desktop.press("#attic");
  await until(() => desktop.said("title") === "#attic");
  await desktop.press("channel options");
  await desktop.press("Leave the channel");
  await desktop.press("Leave: you cannot come back alone");
  await isOut("attic");
});

test("a person that nobody wrote to yet has the options of the others", async () => {
  guri.saveAgent({ name: "leo", model: null, password: null });
  guri.onChange();
  await browser.has("#left .channel", "leo");
  await browser.clickOn("#left .channel", "leo", "right");
  await browser.has(".menu .item", "Add to favorites");
  await shot("web-new-person");
  await browser.click(".menu .item", "Notify me of");
  await browser.click(".menu .item", "Nothing");
  await until(() => guri.attention.levels("emilia", "leo/emilia").alerts === "nothing", "the level");

  guri.saveAgent({ name: "zoe", model: null, password: null });
  guri.onChange();
  await terminal.press(LEFT);
  await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes("@zoe"); });
  await terminal.press("\x0f");
  await terminal.sees("Add to favorites");
  text("terminal-new-person");
  await terminal.press("\x1b");
  await desktop.press("more @zoe");
  await desktop.sees("Notify me of");
  await desktop.key("escape");
});

test("a person subscribes to a channel by its name, after they say yes", async () => {
  await browser.write("#web");
  await browser.has(".option", "Subscribe to #web");
  await shot("web-person");
  expect(guri.isIn("emilia", "web")).toBe(false);
  await browser.click(".option", "Subscribe to #web");
  await isIn("web");
  await browser.opens("#web");

  await terminal.press("#text\r");
  await terminal.sees("Subscribe to #text");
  text("terminal-person");
  await terminal.press("\r");
  await isIn("text");

  await desktop.write("#window");
  await desktop.key("enter");
  await desktop.sees("Subscribe to #window");
  await desktop.key("enter");
  await isIn("window");
  await until(() => desktop.said("title") === "#window");
  expect(browser.errors).toEqual([]);
});
