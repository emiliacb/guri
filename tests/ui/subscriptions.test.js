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
  await Bun.write(`${process.env.SHOTS}/${name}.png`, Buffer.from((await browser.cdp("Page.captureScreenshot")).data, "base64"));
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
  await browser.click(".menu .item", "Agents");
  await browser.has(".menu .item", "@helper");
  expect(await browser.value('[...document.querySelectorAll(".menu .item")].find((one) => one.innerText.startsWith("@helper")).innerText')).toContain("Nothing");
  await browser.click(".menu .item", "@helper");
  await browser.has(".menu .item", "Only when named");
  await shot("web-agents");
  await browser.click(".menu .marked", "Only when named");
  await isNow("mentions");

  await browser.gone(".menu");
  await browser.clickOn("#left .channel", "sales", "right");
  await browser.has(".menu .item", "Agents");
  await chosen("Agents");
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
  await terminal.sees("Agents");
  await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes("Agents"); });
  await terminal.press("\r");
  await terminal.sees("Only when named");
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
  await desktop.press("Agents");
  await desktop.press("@mine");
  await desktop.sees("Only when named");
  expect(desktop.shown()).not.toContain("All messages");
  await desktop.key("escape");
  await desktop.press("channel options");
  await desktop.press("Agents");
  await desktop.press("@helper");
  await desktop.press("All messages");
  await isNow("all");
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
