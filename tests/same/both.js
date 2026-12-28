/** The page and the window of guri, open side by side with the same things in them, and what differs between both. */
import { setSystemTime } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { findProgram } from "../../plugins/desktop/window.js";
import { createBrowser } from "../browser.js";
import { createDesktop, createSecrets } from "../desktop.js";
import { KNOWN, compare, failing } from "./same.js";
import { addRoutine, chatWith, createGateway, provider, until } from "../setup.js";
const HEIGHT = 900;
const SILENT_MS = 45_000; // after these client.js says that the gateway stopped, and the page loads again, so its timer is never held

/** They take many minutes, so they only run for who asks for them, with the folder for the pictures. plugins/desktop/README.md says how. */
export const RUNS = Boolean(process.env.PICTURES && findProgram());

const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
const chat = (agent, name, goal, waits = []) => chatWith({ agent, name, goal, text: goal, waits });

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
      [chat("claude", "new header", "The header looks like the drawing"), chat("claude", "prices page", "The page shows the plans, and a button to start"), chat("helper", "test on phones", "The pages work on a small phone"), chat("helper", "texts", "The home has its texts, in four lines")],
      "I shared it out:\n\n- **claude** makes the header and the prices\n- **helper** writes the texts and tries it on a phone\n\nI tell you when it is out.",
      "The texts are ready, in four lines.",
    ],
    "claude/emilia/new header": [new Promise(() => {})],
    "claude/emilia/prices page": [[call("chat/ask", { questions: [{ text: "Which price do people see first?", why: "It changes the order of the whole page.", options: [{ title: "Month", note: "What most pages like this one do" }, { title: "Year", note: "Two months free, but the number looks big" }] }] })], "The page is ready but for one thing."],
    "helper/emilia/test on phones": [new Promise(() => {})],
    "helper/emilia/texts": [Bun.sleep(500).then(() => [call("POST /messages", { channel: "website", text: "@guri the texts are in the folder" }), call("chat/done", { result: "Four lines, ready" })]), "ok"],
  };
  await guri.call("POST /messages", { channel: "website", text: "@guri make the new home and the `/prices` page, and publish them" }, { person: "emilia" });
  await until(() => guri.find("c.id = ?", guri.channelId("website")).some(({ content }) => content.text === "The texts are ready, in four lines."), "the chats are shared out");
  await guri.call("POST /messages", { channel: guri.channelId("helper/emilia/test on phones"), text: "and on a tablet too, please" }, { person: "emilia" });
  await guri.call("POST /wiki/pages", { name: "lisbon trip" }, { person: "emilia" });
  guri.join("wiki", "ana");
  for (const [person, where] of [["emilia", "where"], ["ana", "**where**"]]) {
    const { page } = await guri.call("GET /wiki", {}, { person });
    await guri.call("PATCH /wiki/pages", { text: `What we know, and ${where} it is.\n\n- [[Lisbon trip]]: the flights\n- [[Food]]`, from: page.body.from }, { person });
  }
  put("ideas", "emilia", "a newsletter?");
  await guri.call("PATCH /messages/:id", { id: guri.find("c.id = ?", guri.channelId("ideas"))[0].id, text: "a newsletter, maybe?", from: 1 }, { person: "emilia" });
  put("ideas", "ana", "The first plan was to send it each Monday, but nobody reads anything on a Monday, so it is better to send it when there is something to tell, and to make it short enough to be read while the coffee is made.");
  put("ideas", "guri", "Like this:\n\n1. write it\n2. read it aloud\n\n> short is better\n\n### Then\n\n```js\nsend(days);\n```\n\n| Day | Who |\n| --- | --- |\n| Friday | ana |");
  put("terminal/first letter", "ana", "I have a **draft**, tell me what you think of it");
  await addRoutine(guri, { first: "09:00", text: "@guri read the news and say what is new" });
  guri.dispatch({ channel: guri.channelId("terminal"), author: "emilia", content: { text: "@guri read the news and say what is new", asked: true } });
  guri.dispatch({ channel: guri.channelId("terminal"), author: "emilia", content: { text: "@guri read the news each day", first: "2027-01-01T09:00:00.000Z", every: "1d" } });
  return guri;
}

export const LEFT = "#left .channel";

/** The middle of what the page shows, once nothing is over it: a click in another thing would be the same in both, and nobody would know. */
export const placeOf = (page, selector, text) => until(() => page.value(`(() => {
  const node = [...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.checkVisibility() && one.textContent.includes(${JSON.stringify(text)}));
  if (!node) return;
  const { x, y, width, height } = node.getBoundingClientRect();
  const at = { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
  const top = document.elementFromPoint(at.x, at.y);
  return top && (top.contains(node) || node.contains(top)) ? at : undefined;
})()`), `the mouse gets to ${selector} ${text}`);

/** Whether something opens in the page if the mouse stays: a hint, the menu of an item or what marks a place. The hints of the browser are in no picture. */
const opensLater = (page) => page.value('Boolean(document.querySelector("ui-tooltip-trigger :hover, .menu :hover, .popup :hover"))');

/** Does something with the mouse where the page has it, which is where the window has it too. */
export const mouse = (selector, text, ...what) => async (page, window) => {
  const at = await placeOf(page, selector, text);
  for (const one of what) await Promise.all([page.mouse({ move: "mouseMoved", down: "mousePressed", up: "mouseReleased" }[one], at, one === "move" ? "none" : "left"), window.ask({ do: one, ...at })]);
};
/** Turns the wheel over something, to go down. */
export const wheel = (selector, by) => async (page, window) => {
  const at = await placeOf(page, selector, "");
  await Promise.all([page.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", ...at, deltaX: 0, deltaY: by }), window.ask({ do: "wheel", ...at, by: -by })]);
};
/** Holds the button of the mouse over something and takes it to the side, slowly, so it stays where the mouse leaves it. */
export const drag = (selector, by) => async (page, window) => {
  const at = await placeOf(page, selector, "");
  const both = (type, what, x) => Promise.all([page.mouse(type, { x, y: at.y }), window.ask({ do: what, x, y: at.y })]);
  await both("mouseMoved", "move", at.x);
  await both("mousePressed", "down", at.x);
  for (let i = 1; i <= 6; i++) await both("mouseMoved", "move", at.x + by * i / 6);
  await Bun.sleep(200);
  await both("mouseReleased", "up", at.x + by);
};
export const click = (selector, text = "") => mouse(selector, text, "move", "down", "up");
/** Opens what a view has: the title of a wiki only shows its pages, and the first one is the wiki. */
export const view = (name) => async (page, window) => {
  if (name !== "Wiki") return click("#left .part-top", name)(page, window);
  if (await page.value('![...document.querySelectorAll("#left .channel .name")].some((one) => one.textContent === "Wiki")')) {
    await click("#left .part-top", name)(page, window);
    await page.has(LEFT, name);
    await page.still();
    await window.ask({});
  }
  await click(LEFT, name)(page, window);
};
/** Chooses an option of a part of the left sidebar. */
export const ofPart = (title, option) => (page, window) => Promise.all([page.ofPart(title, option), window.press(`More of ${title}`).then(() => window.press(option))]);
export const press = (...keys) => async (page, window) => { for (const key of keys) await Promise.all([page.press(key, key === "Enter" ? "\r" : undefined), window.key(key.toLowerCase().replace("arrow", ""))]); };
/** The first letter is a key, which is what the page looks at to show again what Escape hid. */
export const write = (text) => (page, window) => Promise.all([page.press(text[0], text[0]).then(() => text.length > 1 && page.cdp("Input.insertText", { text: text.slice(1) })), window.write(text)]);
/** Chooses all the text of the field that has the keys. */
export const all = (page, window) => Promise.all([page.value("document.activeElement.select()"), window.key("cmd+a")]);
/** What is written and was not sent goes from a channel to another. */
export const clear = async (page, window) => {
  if (await page.value('(() => { const field = document.querySelector("#field"); field.focus(); field.setSelectionRange(0, field.value.length); return Boolean(field.value); })()')) await page.press("Backspace");
  const { field, write } = window.state.window;
  if (!field("draft").text) return;
  write("draft", "");
  await window.hear({ typed: "draft", ...field("draft") });
};
export const section = (name) => (page, window) => Promise.all([page.value('location.hash = "/settings"').then(() => page.click('[aria-label="Settings"] button', name)), window.hear({ act: ["settings"] }).then(() => window.press(`section ${name.toLowerCase()}`))]);
/** Goes to a channel, once both have the same links above it: the one of a plugin that was turned off goes away a moment later, and the channels go up. */
export const go = (name) => async (page, window) => {
  await until(async () => await page.value('document.querySelectorAll("#left .view-link").length') === window.nodes().filter(({ t, titled }) => t === "group" && !titled).length, "both have the same links");
  await click(LEFT, name)(page, window);
};
export const options = click('#header button[aria-label^="What to do"]');

/** @param {"light" | "dark"} mode @param {number} width @param {boolean} [still] whether the person asked for less motion @param {any} [closed] a gateway where nobody logs in, instead of the one with things in it */
export async function openBoth(mode, width, still, closed) {
  const guri = closed ?? await createDemo();
  setSystemTime(new Date()); // the clocks of both stop here
  const page = createBrowser(guri, ["--force-device-scale-factor=2"]);
  const window = createDesktop(guri, createSecrets(), [String(width), String(HEIGHT), ...(mode === "dark" ? ["--dark"] : [])]);
  const file = join(guri.dir, "window.png");
  const features = [{ name: "prefers-color-scheme", value: mode }, ...(still ? [{ name: "prefers-reduced-motion", value: "reduce" }] : [])];

  async function close() {
    window.stop?.();
    window.close();
    await page.close();
    await guri.close();
    setSystemTime();
  }

  try {
    await page.open();
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: HEIGHT, deviceScaleFactor: 0, mobile: false });
    await page.cdp("Emulation.setTimezoneOverride", { timezoneId: Intl.DateTimeFormat().resolvedOptions().timeZone });
    await page.cdp("Emulation.setEmulatedMedia", { features });
    await page.cdp("Browser.grantPermissions", { permissions: ["notifications", "clipboardSanitizedWrite"] }); // the window needs nobody to allow them
    await page.cdp("Emulation.setFocusEmulationEnabled", { enabled: true }); // another Chrome can take it away
    await page.cdp("Emulation.setScrollbarsHidden", { hidden: true }); // they are there for a moment after each turn of the wheel
    await page.cdp("Page.enable");
    await page.cdp("Animation.enable");
    await page.cdp("Animation.setPlaybackRate", { playbackRate: 1 }); // browser.js has it faster, and UI SDK takes what begins behind that time as something that ended
    await page.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `Date.now = () => ${Date.now()}; Date = class extends Date { constructor(...given) { super(...(given.length ? given : [${Date.now()}])); } }; const later = setTimeout; setTimeout = (run, wait, ...given) => globalThis.held && wait >= 100 && wait < ${SILENT_MS} ? held.push(run) : later(run, wait, ...given); document.addEventListener("DOMContentLoaded", () => document.body.style.caretAnimation = "manual")` });
    if (!closed) await page.login();
    await page.cdp("Page.reload");
    if (!closed) {
      await page.has(LEFT, "ideas");
      const token = await page.value('JSON.parse(sessionStorage.getItem("guri")).token');
      window.secrets.get = async () => token; // both are the same session, or each one would be the first of the list
    }
    await window.open();
    await window.sees(closed ? "Log in" : "ideas");
    const { clock: isNew } = await window.ask({});
    if (isNew === undefined) throw new Error("the window was built from another version: build it again");
    if (still) await window.ask({ do: "still" });
  } catch (error) { // nobody else can close what opened
    await close();
    throw error;
  }

  /** What differs between the two pictures, which stay in the folder PICTURES. */
  async function differ(name, limits, known = []) {
    const pictures = [(await page.cdp("Page.captureScreenshot", { format: "png" })).data, (await Bun.file(file).bytes()).toBase64()];
    const all = await page.value(compare(pictures, [...known, ...KNOWN]));
    const start = join(process.env.PICTURES, `${name} ${mode} ${width}${still ? " still" : ""}`);
    writeFileSync(`${start}.json`, JSON.stringify(all));
    pictures.forEach((picture, i) => writeFileSync(`${start} ${i ? "window" : "page"}.png`, Buffer.from(picture, "base64")));
    const wrong = [...failing(all, limits).map(({ kind, name, place, count, moved }) => `${kind} "${name}" at ${place}: ${count} pixels, ${moved} away`), ...page.errors.splice(0).map((error) => `the page failed: ${error}`)];
    return wrong.length ? [...wrong, `see ${start} page.png and window.png`] : [];
  }

  const later = globalThis.setTimeout;
  const held = []; // what the window does later, while the time is stopped

  const moving = "document.getAnimations().filter((one) => one.timeline === document.timeline)"; // and not what goes with a scroll
  /** Whatever ends in the page. What never does is the dot, which has the clock of the window. */
  const ending = `${moving}.filter((one) => one.effect.getTiming().iterations !== Infinity)`;

  /** Ends what moves in the page. The time that hold() stopped is late for ever, and what its library moves begins later. */
  const end = () => page.value(`${ending}.forEach((one) => one.finish())`);

  return {
    guri, page, window, file, differ, close,
    /** Stops the time in both: what begins to move stays in its first instant. The page takes away what closes after a while even if it did not end, so what it does later waits too. */
    async hold() {
      await page.still();
      await page.value("globalThis.held = []; undefined");
      globalThis.setTimeout = (run, wait, ...given) => wait >= 1000 && wait < SILENT_MS ? held.push(run) : later(run, wait, ...given);
      await page.cdp("Animation.setPlaybackRate", { playbackRate: 0 });
      await window.ask({ do: "hold" });
    },
    /** Goes some milliseconds on, to the instant `time` since hold(), and says whether each one still moves. */
    async pass(time, by) {
      const { clock, moves } = await window.ask({ pass: by, picture: file });
      const left = await page.value(`(() => {
        const ending = ${ending};
        const left = Math.max(0, ...ending.map((one) => one.effect.getComputedTiming().endTime - ${time}));
        for (const one of ${moving}) one.currentTime = ending.includes(one) ? ${time} : ${clock * 1000};
        return left;
      })()`);
      await Bun.sleep(50);
      return { page: left > 0, window: moves };
    },
    async goOn() {
      await page.value(`(() => { const all = held; held = undefined; ${ending}.forEach((one) => one.finish()); all.forEach((run) => run()); })()`);
      globalThis.setTimeout = later;
      held.splice(0).forEach((run) => run());
      await page.cdp("Animation.setPlaybackRate", { playbackRate: 1 });
      await window.ask({ do: "go on" });
    },
    /** Puts both in a state, one step after another. */
    async goTo(...steps) {
      for (let i = 0; i < 2; i++) { // a menu, and what it has inside
        await Promise.all([page.press("Escape"), window.key("escape")]);
        await end();
      }
      await this.goOnFrom(...steps);
    },
    /** The same, from the state that they are in. */
    async goOnFrom(...steps) {
      for (const step of steps) {
        await step(page, window, guri);
        await Bun.sleep(500);
        await end();
        await window.ask({}); // half a second for it too, whose time only goes on when something is asked
      }
    },
    /** Waits until nothing moves, and compares them. */
    async look(name, mouse = { x: width / 2, y: 2 }) {
      for (let i = 0; i < 2; i++) await page.mouse("mouseMoved", mouse, "none"); // a button that the first one shows is only under the mouse with the next one
      const later = await opensLater(page);
      let { clock } = await window.ask({ do: "move", ...mouse, picture: file });
      if (later) {
        await Bun.sleep(700);
        ({ clock } = await window.ask({ picture: file }));
      }
      const isMoving = `${moving}.some((one) => one.playState === "running")`;
      do {
        await page.still();
        await page.value(`Promise.all(${moving}.filter((one) => one.effect.getTiming().iterations === Infinity).map(async (one) => { one.pause(); await one.ready; one.currentTime = ${clock * 1000}; })).then(() => {})`); // what never ends
        await Bun.sleep(50);
      } while (await page.value(isMoving)); // something can begin late
      return differ(name);
    },
  };
}
