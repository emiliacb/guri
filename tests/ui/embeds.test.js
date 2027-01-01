/** What ![[page]] shows of a page inside of another one, in the page and in the window. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createDesktop, hasEditor } from "../desktop.js";
import { findProgram } from "../../plugins/desktop/window.js";
import { createGateway, listView, say, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, open, opens, still, unfold, value } = createBrowser(guri);
const who = { person: "emilia" };
const TEXTS = {
  "wiki/recipes": "# Bread\n\nWater and [[Flour]]\n\n## Oven\n\nVery **hot**, see [[#Bread]]\n\n# Soup\n\nWith salt",
  "wiki/flour": "Of wheat\n\n![[Menu]]",
  "wiki/orders": "```sh\nstir --slowly\n```",
  "wiki/guide": "First\n![[Orders]]\nand then\n\n```\nserve\n```",
  "wiki/menu": "Today:\n![[Recipes#Bread]]\nand ![[Flour]]\n\n![[Recipes#Cake]]\n\n| a |\n|---|\n| ![[Flour]] |",
};
const save = async (path, text) => {
  const channel = guri.channelId(path);
  const { page } = await guri.call("GET /wiki", { channel }, who);
  await guri.call("PATCH /wiki/pages", { channel, text, from: page.body.from }, who);
};

setDefaultTimeout(60_000);
beforeAll(async () => {
  guri.create("wiki", "emilia");
  for (const [path, text] of Object.entries(TEXTS)) {
    guri.create(path, "emilia");
    guri.dispatch({ channel: guri.channelId(path), author: "emilia", content: { text } });
  }
  guri.create("sales", "emilia");
  await open();
  await login();
}, 60_000);
afterAll(close);

const mode = async (name) => {
  await click("#header .more");
  await click(".menu .item", name);
  await gone(".menu");
};
/** The words of each one that is not inside of another. */
const embeds = (where) => value(`[...document.querySelectorAll("${where} .embed")].filter((one) => !one.parentElement.closest(".embed")).map((one) => one.innerText.replace(/\\s+/g, " ").trim())`);
const BREAD = "Bread Water and Flour Oven Very hot, see #Bread";
const SEEN = [BREAD, "Flour Of wheat Menu", "“Recipes#Cake” was not found"];

test("a page that is opened by its address shows them too", async () => {
  await value('location.hash = "#/channels/wiki/menu"');
  await cdp("Page.reload"); // so nothing asked for the list of the pages before
  await has(".wiki .embed", "Of wheat");
});

test("a page shows others where they are written, and one of them opens with its button", async () => {
  await click(".view-link", "Wiki");
  await unfold("Wiki");
  await click("#left .open", "Menu");
  await has(".wiki .embed", "Of wheat");
  expect(await embeds(".wiki .text")).toEqual(SEEN);
  expect(await value('document.querySelector(".wiki td").textContent')).toBe("Flour"); // there is no room for one
  await click(".wiki .embed .page-link", "#Bread");
  await has(".wiki h1", "Recipes");
  await click("#left .open", "Menu");
  await click(".wiki .embed > .open[title='Open Flour']");
  await has(".wiki h1", "Flour");
  expect(await embeds(".wiki .text")).toEqual([`Menu Today: ${BREAD} and Flour “Recipes#Cake” was not found a Flour`]);
});

test("the field of a page shows the same, and what changes in one is seen in the others", async () => {
  await click("#left .open", "Menu");
  await mode("Live preview");
  const drawn = () => value('[...document.querySelectorAll(".writer .rubric-drawn")].map(({ shadowRoot }) => shadowRoot.firstChild.shadowRoot.querySelector(".text").innerText.replace(/\\s+/g, " ").trim())');
  await until(async () => (await drawn()).join() === SEEN.join(), "the field shows them");
  const hints = () => value('[...document.querySelector(".writer .rubric-drawn").shadowRoot.firstChild.shadowRoot.querySelectorAll(".page-link")].map(({ textContent, title }) => [textContent, title])');
  await until(async () => (await hints()).length === 2, "its links are drawn");
  expect(await hints()).toEqual([["Flour", ""], ["#Bread", "recipes#Bread"]]);
  await save("wiki/recipes", TEXTS["wiki/recipes"].replace("Water", "Milk"));
  await until(async () => (await drawn())[0] === BREAD.replace("Water", "Milk"), "the field has the change");
  const [x, y] = await value('(({ x, y, width, height }) => [x + width / 2, y + height / 2])(document.querySelectorAll(".writer .rubric-drawn")[1].shadowRoot.firstChild.shadowRoot.querySelector(".open").getBoundingClientRect())');
  for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  await has(".wiki h1", "Flour");
  await click("#left .open", "Menu");
  await mode("Source");
  await until(async () => !(await drawn()).length, "the source shows none");
  await mode("Preview");
  await has(".wiki .embed", "Milk and Flour");
});

test("a message shows one, also while it is written, and its button opens it", async () => {
  await click("#left .open", "sales");
  await opens("#sales");
  await until(() => value('document.querySelector("#field")?.isContentEditable'), "the field is of Rubric");
  await cdp("Input.insertText", { text: "look ![[Recipes#Oven]] now" });
  await until(() => value('document.querySelector("#field .rubric-drawn")?.shadowRoot.firstChild.shadowRoot.textContent.includes("Very hot")'), "the draft shows it");
  await value('document.querySelector("#field").value = ""');
  await say(guri, "look ![[Recipes#Oven]] now ![[Nowhere]]", "sales", "emilia");
  await has("#thread .embed", "Very hot");
  expect(await embeds("#thread")).toEqual(["Oven Very hot, see #Bread", "“Nowhere” was not found"]);
  await click("#thread .embed > .open");
  await has(".wiki h1", "Recipes");
});

test("what is shown stays in the column of the text, and its own code is copied, also in the field", async () => {
  await value("navigator.clipboard.writeText = async (text) => { window.wrote = text; }");
  await click("#left .open", "Guide");
  await has(".wiki .embed", "stir");
  const sides = (node) => `(({ left, right }) => [Math.round(left), Math.round(right)])(${node}.getBoundingClientRect())`;
  const [shown, own, code, words] = await value(`[${['.wiki .embed', '.wiki .embed .code', '.wiki .text > p ~ .code', '.wiki .text > p'].map((one) => sides(`document.querySelector("${one}")`))}]`);
  expect([shown, own[1], code]).toEqual([words, words[1], words]);
  await mode("Live preview");
  const inside = (selector) => `document.querySelector(".writer .rubric-drawn")?.shadowRoot.firstChild.shadowRoot.querySelector("${selector}")`;
  await until(() => value(`Boolean(${inside(".copy-code")})`), "the field shows it");
  expect(await value(`[${sides(inside(".embed"))}, ${sides(inside(".embed .code"))}]`)).toEqual([words, own]);
  const [x, y] = await value(`(({ x, y, width, height }) => [x + width / 2, y + height / 2])(${inside(".copy-code")}.getBoundingClientRect())`);
  await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  await until(() => value("window.wrote === 'stir --slowly'"), "the code is copied");
  await mode("Preview");
});

test("the titles of a page that is shown inside another one are not titles of this one", async () => {
  guri.create("wiki/meals", "emilia");
  guri.dispatch({ channel: guri.channelId("wiki/meals"), author: "emilia", content: { text: "## Monday\n\n![[Recipes]]" } });
  await click("#left .row .open", "Meals");
  await has(".wiki .embed h2", "Oven");
  expect(await value('document.querySelector(".outline").hidden')).toBe(true);
  await save("wiki/meals", "## Monday\n\n![[Recipes]]\n\n### 🥖 Friday");
  const listed = () => value('[...document.querySelectorAll(".outline-title")].map((one) => one.textContent).join()');
  for (const how of ["Preview", "Live preview", "Source", "Preview"]) {
    await mode(how);
    await until(async () => await listed() === "Monday,🥖 Friday", how);
  }
  /** How far the middle of the page is from the middle of what there is for it. */
  const off = () => value('(() => { const page = document.querySelector(".wiki").closest(".page"); const { x, width } = document.querySelector(".wiki article").getBoundingClientRect(); return Math.round(x + width / 2 - page.getBoundingClientRect().x - page.clientWidth / 2); })()');
  /** Where the two buttons end and begin. */
  const spot = () => value('[document.querySelector(".mode").getBoundingClientRect().right, document.querySelector(".outline-button").getBoundingClientRect().left].join()');
  /** How far the name in the bar is from the button of the left sidebar. */
  const named = () => value('document.querySelector("#header h1").getBoundingClientRect().x - document.querySelector("#header .side").getBoundingClientRect().right');
  /** Where the title begins. */
  const begins = () => value('document.querySelector(".wiki h1").getBoundingClientRect().x');
  /** How far the drawing of each button of a sidebar is from its end of the bar. */
  const ends = () => value('(() => { const bar = document.querySelector("#header").getBoundingClientRect(); const left = document.querySelector("#header .side .icon").getBoundingClientRect(); const right = document.querySelector("#header .joined > :last-child .icon").getBoundingClientRect(); return [left.x - bar.x, bar.right - right.right]; })()');
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1512, height: 900, deviceScaleFactor: 1, mobile: false }); // with room for the column of the titles
  await has(".outline-button[aria-pressed=true]");
  expect(await off()).toBe(-110); // the text is in the middle of what the column leaves
  const [at, title, name] = [await spot(), await begins(), await named()];
  expect(name).toBeLessThan(24);
  const [left, right] = await ends();
  expect(Math.abs(left - right)).toBeLessThan(1);
  await click(".outline-button[aria-pressed=true]"); // beside Edit
  await has(".outline-button[aria-pressed=false]");
  await still();
  expect([await spot(), await begins(), await named(), await off()]).toEqual([at, title + 110, name, 0]);
  await click(".mode");
  await has(".mode[aria-label=Done]");
  expect(await spot()).toBe(at); // nothing moves them
  await click(".mode");
  await click(".outline-button[aria-pressed=false]");
  await has(".outline-button[aria-pressed=true]");
  await still();
  expect(await begins()).toBe(title);
  const [rights, starts] = await value('(() => { const edges = (node) => { const range = document.createRange(); range.selectNodeContents(node); return range.getBoundingClientRect(); }; return [[".outline", ".outline-button"].map((one) => document.querySelector(one).getBoundingClientRect().right), [...document.querySelectorAll(".outline-title")].map((one) => edges(one).x)]; })()');
  expect(rights[0]).toBe(rights[1]);
  expect(starts[0]).toBe(starts[1]); // a deeper one, with an emoji, begins where the others do
  await cdp("Emulation.clearDeviceMetricsOverride");
});

test("one click on Wiki opens it once it is a link again, and nothing is unfolded under it", async () => {
  await guri.call("PUT /sidebars", {}, { person: "emilia" });
  await click("#left .open", "sales");
  await gone(".wiki .text");
  await click(".view-link", "Wiki");
  await has("#header h1", "Wiki");
  await gone("#left .open", "Menu");
});

test("nothing failed in the page", () => expect(errors).toEqual([]));

/** In the window, with its program where somebody built it. */
const isBuilt = Boolean(findProgram());
const desktop = createDesktop(guri, undefined, isBuilt ? ["1000", "900"] : undefined);
afterAll(async () => {
  await desktop.stop?.();
  desktop.close();
});

test.skipIf(!isBuilt)("in the window, in a page that is read and in a message", async () => {
  await desktop.open();
  await desktop.login();
  await desktop.sees("sales");
  await desktop.press(`row ${guri.channelId("sales")}`);
  await desktop.sees("Very ");
  await desktop.press("Wiki");
  await desktop.sees("Meals");
  await listView(guri);
  await until(async () => desktop.nodes().some(({ label }) => label === "Menu") && !(await desktop.ask({})).moves, "it is still");
  await desktop.press("Menu");
  for (const words of ["Milk and ", "Of wheat", "“Recipes#Cake” was not found"]) await desktop.sees(words);
  expect(desktop.shown()).not.toContain("![[");
});

test.skipIf(!hasEditor)("in the window, in the field where a page is written", async () => {
  await desktop.press("channel options");
  await desktop.press("Live preview");
  const trees = () => desktop.sent.filter(({ embed }) => embed).map(({ embed }) => embed);
  await until(() => ["Milk and ", "Of wheat", "Cake” was not found"].every((words) => trees().some(({ draft, tree }) => !draft && JSON.stringify(tree).includes(words))), "the field has them");
  const buttons = (node) => [...(node.label === "Open Flour" ? [node] : []), ...(node.in ?? []).flatMap(buttons)];
  const { key } = buttons(trees().findLast(({ path }) => path.endsWith("=Flour")).tree)[0];
  await until(() => desktop.ask({ do: "click", key }).then(() => true, () => false), "the program draws its button");
  await until(() => desktop.nodes().some(({ key: name, in: [first] = [] }) => name === "page name" && first.s === "Flour"), "the page is open");
});
