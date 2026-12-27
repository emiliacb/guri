/** The page and the window of guri have to be the same picture. Both are taken in each state, and what differs is said by the text of the page that is there. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { LEFT, RUNS, clear, openBoth, section } from "./both.js";

/** Clicks on something of a section. */
const inside = (name, texts, labels) => async (page, window) => {
  await section(name)(page, window);
  for (const text of texts) await page.click("#page .page button", text);
  for (const label of labels) await window.press(label);
};
const type = (page, text) => page.cdp("Input.insertText", { text });
const first = ({ state: { app } }) => app.messages(app.state.channel)[0].id;
const idOf = (window, name) => window.state.app.places().find((one) => one.name === name).id;
const go = (window, name) => window.press(`work ${idOf(window, name)}`);
/** The options of a page of the wiki, whose button is there with the mouse over its row. */
const pageOptions = (text, name) => [async (page) => {
  await page.mouse("mouseMoved", await page.value(`(() => { const { x, y } = [...document.querySelectorAll("#left .links .row")].find((one) => one.textContent.startsWith("${text}")).getBoundingClientRect(); return { x: x + 40, y: y + 10 }; })()`), "none");
  await page.click("#left .links .row.current [aria-label='What to do with it']");
}, (window) => window.press(`more ${idOf(window, name)}`)];
/** The options of a row, with the right button of the mouse. */
const options = [(page) => page.clickOn(LEFT, "website", "right"), async (window) => { await window.hear({ act: ["options", idOf(window, "#website"), undefined, "left"], x: 30, y: 298 }); }];

/** How the person gets to each state from the one before, in the page and in the window, and where the mouse is then, if it is over something. Escape is pressed before. */
const STATES = {
  "no channel": [() => {}, () => {}],
  "a place that is missing": [async (page) => { await type(page, "hello"); await page.press("Enter", "\r"); }, async (window) => { await window.write("hello"); await window.press("send"); }],
  "who the next message goes to": async (page, window) => { await clear(page, window); await Promise.all([page.click("button.place"), window.press("place")]); },
  "a channel with nothing": [(page) => page.click(LEFT, "sales"), (window) => window.press("#sales")],
  "a conversation": [(page) => page.click(LEFT, "ideas"), (window) => window.press("#ideas")],
  "a message that is changed": [(page) => page.click(".message .edit"), (window) => window.press(`change ${first(window)}`)],
  "what a message said before": [(page) => page.click(".changed"), (window) => window.press(`versions ${first(window)}`)],
  "the names that fit": [async (page) => { await page.click("#field"); await page.press("@", "@"); }, (window) => window.write("@")],
  "a place that is found": [async (page) => { await page.press("Backspace"); await page.click("button.place"); await page.still(); await Bun.sleep(100); await type(page, "wi"); }, async (window) => { await window.key("backspace"); await window.press("place"); await window.write("wi"); }],
  "a new channel": [(page) => page.click("#left .plain button"), (window) => window.press("more channels").then(() => window.press("New channel…"))],
  "a text that is picked": [async (page) => { for (const [type, x, y] of [["mousePressed", 400, 379], ["mouseMoved", 700, 402], ["mouseReleased", 700, 402]]) await page.mouse(type, { x, y }); }, (window) => window.ask({ do: "drag", x: 400, y: 379, tox: 700, toy: 402 })],
  "a card of chats": [(page) => page.click(LEFT, "website"), (window) => window.press("#website")],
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
  "another page": [(page) => page.click("#left .links .row .open", "Lisbon"), (window) => window.press(`row ${idOf(window, "#wiki/lisbon trip")}`)],
  "the menu of another page": pageOptions("Lisbon", "#wiki/lisbon trip"),
  "the menu of another page in its header": [(page) => page.click('#header button[aria-label^="What to do"]'), (window) => window.press("channel options")],
  "a page that is created": [(page) => page.click("#left .links ui-tooltip-trigger button"), (window) => window.press("More of Wiki").then(() => window.press("New page"))],
  "the board": [(page) => page.click("#left .view-link", "Board"), (window) => window.press("row link GET /board")],
  "the routines": [(page) => page.click("#left .view-link", "Routines"), (window) => window.press("row link GET /routines")],
  "what is done": [(page) => page.click("#right .archive button", "Done"), (window) => window.press("work done")],
  "what a chat asks": [(page) => page.click("#right .job", "prices page"), (window) => go(window, "@claude/prices page")],
  "the menu of a chat": [(page) => page.click('#header button[aria-label^="What to do"]'), (window) => window.press("channel options")],
  "a message that waits": [(page) => page.click("#right .job", "test on phones"), (window) => go(window, "@helper/test on phones")],
  "what went wrong": [async (page) => { await options[0](page); await page.click(".menu .item", "Rename"); await page.still(); await type(page, "WRONG!"); await page.press("Enter", "\r"); }, async (window) => { await options[1](window); await window.press("Rename…"); await window.write("WRONG!"); await window.key("enter"); }],
  "what a routine asked": [(page) => page.click(LEFT, "terminal"), (window) => window.press("#terminal")],
  ...Object.fromEntries(["Profile", "Notifications", "Shortcuts", "Agents", "People", "Plugins", "Advanced"].map((name) => [`the settings, ${name}`, section(name)])),
  "a text of the settings that is written": inside("Profile", ["Edit"], ["Edit: About you"]),
  "a question before an action": inside("People", ["@ana", "Remove"], ["@ana", "Remove: Remove"]),
  "what a form asks": inside("Profile", ["Change"], ["Change: Password"]),
};

/** Where the right sidebar does not fit beside the conversation. */
const NARROW = {
  ...Object.fromEntries(["a conversation", "a card of chats", "the board", "a page of the wiki"].map((name) => [name, STATES[name]])),
  "what the agents do": [async (page) => { await page.click(LEFT, "ideas"); await Bun.sleep(500); await page.click('#header button[aria-label$="right sidebar"]'); }, async (window) => { await window.press("#ideas"); await window.press("Show the right sidebar"); }],
};

const WRONG = {
  "an icon that is missing": ['document.querySelector("#header .icon").style.visibility = "hidden"', 'box "icon-button side"'],
  "a word that is another": ['[...document.querySelectorAll("#left .row .name")].find((one) => one.textContent === "ideas").firstChild.data = "ideos"', 'word "ideos"'],
  "one pixel of padding": ['document.querySelector("#left .me").style.paddingLeft = parseFloat(getComputedStyle(document.querySelector("#left .me")).paddingLeft) + 1 + "px"', "-2,0 away"],
  "another color": ['document.querySelector("#left").style.background = "rgb(238 235 228)"', 'box "links"'],
};

describe.skipIf(!RUNS).each([["light", 1440, STATES], ["dark", 1440, STATES], ["light", 1000, NARROW]])("in %s, %i wide", (mode, width, states) => {
  let both;

  beforeAll(async () => { both = await openBoth(mode, width); }, 30_000);
  afterAll(() => both?.close());

  test.each(Object.entries(states))("%s", async (name, state) => {
    await both.goTo(typeof state === "function" ? state : (page, window) => Promise.all([state[0](page), state[1](window)]));
    expect(await both.look(name, state[2])).toEqual([]);
  }, 20_000);

  /** Each one is wrong in the page for a moment, so it is known that it would be found. */
  test.each(Object.entries(WRONG))("it finds %s", async (name, [change, found]) => {
    await both.goTo((page, window) => Promise.all([page.click(LEFT, "ideas"), window.press("#ideas")]));
    await both.page.value(change);
    expect(await both.look(name)).toContainEqual(expect.stringContaining(found));
    await both.page.cdp("Page.reload");
    await both.page.has(LEFT, "ideas");
  }, 20_000);
});
