/** The page and the window of guri have to be the same picture. Both are taken in each state, and what differs is said by the text of the page that is there. The window is only there where somebody built it. */
import { afterAll, beforeAll, describe, expect, setSystemTime, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { findProgram } from "../../plugins/desktop/window.js";
import { createBrowser } from "../browser.js";
import { createDesktop, createSecrets } from "../desktop.js";
import { createGateway, provider, routinesOf, until } from "../setup.js";

const LIMIT = 0.15; // of each hundred pixels. What is left is the title, which the buttons of the window move, the names of the sessions, and the letters, which each program draws in its own way
const HEIGHT = 900;

/** In the page, where the browser reads both pictures. A pixel differs if the other picture has none like it at one point or less, and it counts if the ones beside it differ too: the edges of the letters are never the same, but a color or a line is. */
const COMPARE = `async (...files) => {
  const [ours, theirs] = await Promise.all(files.map(async (file) => {
    const image = await createImageBitmap(new Blob([Uint8Array.fromBase64(file)]));
    const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d");
    canvas.drawImage(image, 0, 0);
    return canvas.getImageData(0, 0, image.width, image.height);
  }));
  const reach = [-2, -1, 0, 1, 2].flatMap((y) => [-2, -1, 0, 1, 2].map((x) => (y * ours.width + x) * 4));
  const isIn = (one, other, i) => reach.some((step) => [0, 1, 2].every((color) => Math.abs(one.data[i + color] - other.data[i + step + color]) <= 6));
  const differs = Uint8Array.from({ length: ours.data.length / 4 }, (_, i) => !(isIn(ours, theirs, i * 4) && isIn(theirs, ours, i * 4)));
  const places = new Map();
  for (let i = 0; i < differs.length; i++) {
    if (![0, 1, ours.width, ours.width + 1].every((step) => differs[i + step])) continue;
    const node = document.elementFromPoint(i % ours.width / 2, Math.floor(i / ours.width) / 2);
    places.set(node, (places.get(node) ?? 0) + 1);
  }
  const share = (count) => Math.round(count / ours.data.length * 400_000) / 1000;
  return { share: share([...places.values()].reduce((sum, count) => sum + count, 0)), places: [...places].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([node, count]) => share(count) + "% in " + (node.innerText || node.id || node.className).slice(0, 40)) };
}`;

const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
const task = (agent, name, goal, waits = []) => call("POST /tasks", { agent, name, goal, text: goal, waits });

async function createDemo() {
  const guri = createGateway();
  const put = (channel, author, text) => guri.dispatch({ channel: guri.channelId(channel), author, content: { text } });
  for (const name of ["claude", "helper"]) guri.saveAgent({ name, model: "sonnet", password: null });
  for (const name of ["website", "sales", "ideas", "terminal/first letter"]) guri.create(name, "emilia");
  for (const name of ["@guri", "@claude", "@helper", "@ana"]) guri.join(name, "emilia");
  guri.join("website", "ana");
  guri.editChannel(guri.channelId("website"), { goal: "The new home and the prices are out" }, "emilia");
  put("website", "ana", "The photos of the team are in the folder. Use the ones with **daylight**.");
  provider.at = {
    website: [
      [task("claude", "new header", "The header looks like the drawing"), task("claude", "prices page", "The page shows the plans, and a button to start"), task("helper", "test on phones", "The pages work on a small phone"), task("helper", "texts", "The home has its texts, in four lines")],
      "I shared it out:\n\n- **claude** makes the header and the prices\n- **helper** writes the texts and tries it on a phone\n\nI tell you when it is out.",
      "The texts are ready, in four lines.",
    ],
    "claude/emilia/new header": [new Promise(() => {})],
    "claude/emilia/prices page": [[call("task/ask", { questions: [{ text: "Which price do people see first?", why: "It changes the order of the whole page.", options: [{ title: "Month", note: "What most pages like this one do" }, { title: "Year", note: "Two months free, but the number looks big" }] }] })], "The page is ready but for one thing."],
    "helper/emilia/test on phones": [new Promise(() => {})],
    "helper/emilia/texts": [Bun.sleep(500).then(() => [call("task/done", { result: "Four lines, ready" })]), "ok"],
  };
  await guri.call("POST /messages", { channel: "website", text: "@guri make the new home and the `/prices` page, and publish them" }, { person: "emilia" });
  await until(() => guri.find("c.id = ?", guri.channelId("website")).some(({ content }) => content.text === "The texts are ready, in four lines."), "the tasks are shared out");
  await guri.call("POST /messages", { channel: guri.channelId("helper/emilia/test on phones"), text: "and on a tablet too, please" }, { person: "emilia" });
  await guri.call("POST /wiki/pages", { name: "lisbon trip" }, { person: "emilia" });
  const part = put("wiki", "emilia", "What we know, and where it is.\n\n- [[Lisbon trip]]: the flights\n- [[Food]]");
  guri.join("wiki", "ana");
  await guri.call("PATCH /messages/:id", { id: part.id, text: "What we know, and **where** it is.\n\n- [[Lisbon trip]]: the flights\n- [[Food]]", from: 1 }, { person: "ana" });
  put("ideas", "emilia", "a newsletter?");
  await guri.call("PATCH /messages/:id", { id: guri.find("c.id = ?", guri.channelId("ideas"))[0].id, text: "a newsletter, maybe?", from: 1 }, { person: "emilia" });
  put("ideas", "ana", "The first plan was to send it each Monday, but nobody reads anything on a Monday, so it is better to send it when there is something to tell, and to make it short enough to be read while the coffee is made.");
  put("ideas", "guri", "Like this:\n\n1. write it\n2. read it aloud\n\n> short is better\n\n### Then\n\n```js\nsend(days);\n```\n\n| Day | Who |\n| --- | --- |\n| Friday | ana |");
  put("terminal/first letter", "ana", "I have a **draft**, tell me what you think of it");
  routinesOf(guri).create({ first: "09:00", every: "1d", text: "@guri read the news and say what is new" }, { person: "emilia" });
  guri.dispatch({ channel: guri.channelId("terminal"), author: "emilia", content: { text: "@guri read the news and say what is new", asked: true } });
  guri.dispatch({ channel: guri.channelId("terminal"), author: "emilia", content: { text: "@guri read the news each day", first: "2027-01-01T09:00:00.000Z", every: "1d" } });
  return guri;
}

const LEFT = "#left .row:not(.plain)";
const settings = (name) => [async (page) => { await page.value('location.hash = "/settings"'); await page.click('[aria-label="Settings"] button', name[0].toUpperCase() + name.slice(1)); }, async (window) => { await window.hear({ act: ["settings"] }); await window.press(`section ${name}`); }];
/** Clicks on something of a section. */
const inside = (name, texts, labels) => [async (page) => { await settings(name)[0](page); for (const text of texts) await page.click("#page .page button", text); }, async (window) => { await settings(name)[1](window); for (const label of labels) await window.press(label); }];
const type = (page, text) => page.cdp("Input.insertText", { text });
const first = ({ state: { app } }) => app.messages(app.state.channel)[0].id;
const idOf = (window, name) => window.state.app.places().find((one) => one.name === name).id;
const go = (window, name) => window.press(`work ${idOf(window, name)}`);
/** The options of a page of the wiki, whose button is there with the mouse over its row. */
const pageOptions = (text, name) => [async (page) => {
  await page.mouse("mouseMoved", await page.value(`(() => { const { x, y } = [...document.querySelectorAll(".pages .channel")].find((one) => one.textContent.startsWith("${text}")).getBoundingClientRect(); return { x: x + 40, y: y + 10 }; })()`), "none");
  await page.click(".pages .acts button");
}, (window) => window.press(`more of ${idOf(window, name)}`)];
/** The options of a row, with the right button of the mouse. */
const options = [(page) => page.clickOn(LEFT, "website", "right"), async (window) => { await window.hear({ act: ["options", idOf(window, "#website"), undefined, "left"], x: 30, y: 340 }); }];

/** How the person gets to each state from the one before, in the page and in the window, and where the mouse is then, if it is over something. Escape is pressed before. */
const STATES = {
  "no channel": [() => {}, () => {}],
  "a channel with nothing": [(page) => page.click(LEFT, "sales"), (window) => window.press("#sales")],
  "a conversation": [(page) => page.click(LEFT, "ideas"), (window) => window.press("#ideas")],
  "a message that is changed": [(page) => page.click(".message .edit"), (window) => window.press(`change ${first(window)}`)],
  "what a message said before": [(page) => page.click(".changed"), (window) => window.press(`versions ${first(window)}`)],
  "the names that fit": [(page) => page.click("#tools button[aria-label^=\"Name\"]"), (window) => window.press("Name somebody")],
  "a place that is found": [async (page) => { await page.press("Backspace"); await page.click("button.place"); await page.still(); await Bun.sleep(100); await type(page, "wi"); }, async (window) => { await window.key("backspace"); await window.press("place"); await window.write("wi"); }],
  "a new channel": [(page) => page.click("#left .plain button"), (window) => window.press("new channels")],
  "a text that is picked": [async (page) => { for (const [type, x, y] of [["mousePressed", 400, 379], ["mouseMoved", 700, 402], ["mouseReleased", 700, 402]]) await page.mouse(type, { x, y }); }, (window) => window.ask({ do: "drag", x: 400, y: 379, tox: 700, toy: 402 })],
  "a card of tasks": [(page) => page.click(LEFT, "website"), (window) => window.press("#website")],
  "the menu of a row": options,
  "what a menu has inside": [async (page) => { await options[0](page); await page.click(".menu .item", "Notify"); }, async (window) => { await options[1](window); await window.press("Notify me of"); }],
  "a name that is changed": [async (page) => { await options[0](page); await page.click(".menu .item", "Rename"); }, async (window) => { await options[1](window); await window.press("Rename…"); }],
  "the menu of the header": [(page) => page.click('#header button[aria-label^="What to do"]'), (window) => window.press("channel options")],
  "all the keys": [async (page) => { await page.click(LEFT, "website"); await page.press("?"); }, async (window) => { await window.press("#website"); await window.key("?"); }],
  "a key that is found": [async (page) => { await page.press("?"); await page.still(); await type(page, "conv"); }, async (window) => { await window.key("?"); await window.write("conv"); }],
  "what changed in a channel": [async (page) => { await page.click('#header button[aria-label^="What to do"]'); await page.click(".menu .item", "Changes"); }, async (window) => { await window.press("channel options"); await window.press("Changes"); }],
  "the menu of the person": [(page) => page.click(".me"), (window) => window.press("me")],
  "where to go": [(page) => page.click("button.place"), (window) => window.press("place")],
  "a page of the wiki": [(page) => page.click("#left .view-link", "Wiki"), (window) => window.press("row link GET /wiki")],
  "a part of a page with the mouse over it": [() => {}, () => {}, { x: 700, y: 130 }],
  "the menu of a page in its header": [(page) => page.click('#header button[aria-label^="What to do"]'), (window) => window.press("channel options")],
  "the menu of the first page": pageOptions("Home", "#wiki"),
  "the menu of another page": pageOptions("Lisbon", "#wiki/lisbon trip"),
  "another page": [(page) => page.click(".pages .open", "Lisbon"), (window) => window.press(`page ${idOf(window, "#wiki/lisbon trip")}`)],
  "the menu of another page in its header": [(page) => page.click('#header button[aria-label^="What to do"]'), (window) => window.press("channel options")],
  "a page that is created": [(page) => page.click(".pages .plain button"), (window) => window.press("New page")],
  "the board": [(page) => page.click("#left .view-link", "Board"), (window) => window.press("row link GET /board")],
  "the routines": [(page) => page.click("#left .view-link", "Routines"), (window) => window.press("row link GET /routines")],
  "what is archived": [(page) => page.click("#right .archive button"), (window) => window.press("work archived")],
  "what a task asks": [(page) => page.click("#right .job", "prices page"), (window) => go(window, "@claude/prices page")],
  "the menu of a task": [(page) => page.click('#header button[aria-label^="What to do"]'), (window) => window.press("channel options")],
  "a message that waits": [(page) => page.click("#right .job", "test on phones"), (window) => go(window, "@helper/test on phones")],
  "what went wrong": [async (page) => { await options[0](page); await page.click(".menu .item", "Rename"); await page.still(); await type(page, "WRONG!"); await page.press("Enter", "\r"); }, async (window) => { await options[1](window); await window.press("Rename…"); await window.write("WRONG!"); await window.key("enter"); }],
  "what a routine asked": [(page) => page.click(LEFT, "terminal"), (window) => window.press("#terminal")],
  ...Object.fromEntries(["profile", "notifications", "shortcuts", "agents", "people", "plugins", "advanced"].map((name) => [`the settings, ${name}`, settings(name)])),
  "a text of the settings that is written": inside("profile", ["Edit"], ["Edit: About you"]),
  "a question before an action": inside("people", ["@ana", "Remove"], ["@ana", "Remove: Remove"]),
  "what a form asks": inside("profile", ["Change"], ["Change: Password"]),
};

/** Where the right sidebar does not fit beside the conversation. */
const NARROW = {
  ...Object.fromEntries(["a conversation", "a card of tasks", "the board", "a page of the wiki"].map((name) => [name, STATES[name]])),
  "what the agents do": [async (page) => { await page.click(LEFT, "ideas"); await Bun.sleep(500); await page.click('#header button[aria-label$="right sidebar"]'); }, async (window) => { await window.press("#ideas"); await window.press("Show the right sidebar"); }],
};

describe.skipIf(!findProgram()).each([["light", 1440, STATES], ["dark", 1440, STATES], ["light", 1000, NARROW]])("in %s, %i wide", (mode, width, states) => {
  let guri;
  let page;
  let window;

  beforeAll(async () => {
    guri = await createDemo();
    setSystemTime(new Date()); // the clocks of both stop here
    page = createBrowser(guri, ["--force-device-scale-factor=2"]);
    window = createDesktop(guri, createSecrets(), [String(width), String(HEIGHT), ...(mode === "dark" ? ["--dark"] : [])]);
    await page.open();
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: HEIGHT, deviceScaleFactor: 0, mobile: false });
    await page.cdp("Emulation.setTimezoneOverride", { timezoneId: Intl.DateTimeFormat().resolvedOptions().timeZone });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: mode }] });
    await page.cdp("Browser.grantPermissions", { permissions: ["notifications", "clipboardSanitizedWrite"] }); // the window needs nobody to allow them
    await page.cdp("Page.enable");
    await page.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `Date.now = () => ${Date.now()}; Date = class extends Date { constructor(...given) { super(...(given.length ? given : [${Date.now()}])); } }; document.addEventListener("DOMContentLoaded", () => document.body.style.caretAnimation = "manual")` });
    await page.cdp("Page.reload");
    await Bun.sleep(500);
    await page.login();
    await window.open();
    await window.login();
    await window.sees("ideas");
  }, 30_000);
  afterAll(async () => {
    window?.stop?.();
    window?.close();
    await page?.close();
    await guri?.close();
    setSystemTime();
  });

  test.each(Object.entries(states))("%s", async (name, [inPage, inWindow, mouse = { x: width / 2, y: 2 }]) => {
    for (let i = 0; i < 2; i++) await Promise.all([page.press("Escape").then(page.still), window.key("escape")]); // a menu, and what it has inside
    await Promise.all([inPage(page), inWindow(window)]);
    await Bun.sleep(500);
    const file = join(guri.dir, "window.png");
    await page.mouse("mouseMoved", mouse, "none");
    await window.ask({ do: "move", ...mouse, picture: file });
    await page.still();
    const pictures = [(await page.cdp("Page.captureScreenshot", { format: "png" })).data, (await Bun.file(file).bytes()).toBase64()];
    const { share, places } = await page.value(`(${COMPARE})(...${JSON.stringify(pictures)})`);
    if (process.env.PICTURES) {
      console.log(`${share}% ${name} ${mode} ${width}`);
      pictures.forEach((picture, i) => writeFileSync(join(process.env.PICTURES, `${name} ${mode} ${width} ${i ? "window" : "page"}.png`), Buffer.from(picture, "base64")));
    }
    expect(share, places.join("\n")).toBeLessThan(LIMIT);
  }, 20_000);
});
