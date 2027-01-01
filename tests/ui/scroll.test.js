/** What says that there is more, and the mouse that drags what scrolls to the side. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addPlugin, addChats, addViews, createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, mouse, open, opens, press, still, value } = createBrowser(guri);
const node = (selector) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.checkVisibility())`;
const scrollTo = (selector, to) => value(`${node(selector)}.scrollTo(${JSON.stringify(to)})`);
/** How much the shade of each side is seen, from 0 to 1. */
const shades = (selector) => value(`(async () => { for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame); return ["::before", "::after"].map((part) => { const { content, opacity } = getComputedStyle(${node(selector)}, part); return content === "none" ? 0 : Number(opacity); }); })()`);
const size = (width, height) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
const left = (selector) => value(`${node(selector)}.scrollLeft`);
const middle = (selector) => value(`(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(${node(selector)}.getBoundingClientRect())`);

/** Moves the mouse to a side while it is pressed, and stops before it is let go, or not. */
async function drag(from, by, { stops = true } = {}) {
  await mouse("mouseMoved", from, "none");
  await mouse("mousePressed", from);
  for (let i = 1; i <= 5; i++) await mouse("mouseMoved", { x: from.x + by * i / 5, y: from.y });
  if (stops) await Bun.sleep(150);
  await mouse("mouseReleased", { x: from.x + by, y: from.y });
}

setDefaultTimeout(20_000);
beforeAll(async () => {
  for (const name of ["sales", ...Array.from({ length: 30 }, (_, i) => `place-${i}`)]) guri.create(name, "emilia");
  for (let i = 0; i < 12; i++) guri.saveAgent({ name: `agent-${i}`, model: "sonnet", password: null });
  for (let i = 0; i < 40; i++) guri.send(`${"word ".repeat(30)}\n\n\`\`\`js\n${"long(); ".repeat(60)}\n\`\`\``, { channel: guri.channelId("sales"), author: "emilia" });
  addPlugin(guri.dir, "board", `export const read = () => ({ kind: "board", title: "Board", columns: [{ title: "Needs attention", cards: [{ id: 1, title: "prices", text: "a page", agent: "guri", actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: "sales" } }] }] }, { title: "Working now" }, { title: "Waiting" }, { title: "Archived" }] });`, { "GET /board": { function: "read", by: "member", help: "the work", view: "Board", kind: "board", icon: "board", place: "center", order: 0 } });
  addViews(guri);
  addPlugin(guri.dir, "more", "export const read = () => ({ title: \"More notes\", rows: [] });", { "GET /more": { function: "read", by: "member", help: "for the tests", view: "More notes" } });
  addChats(guri, { "guri/emilia/header": { agent: "guri", by: "emilia", state: "working", step: "", since: Date.now(), result: "" } });
  guri.channelId("guri/emilia/header");
  await open();
  await login();
}, 30_000);
afterAll(close);

test("what scrolls has a shade only at the side where there is more", async () => {
  expect(await shades("#left .list")).toEqual([0, 1]);
  await scrollTo("#left .list", { top: 6 });
  expect(await shades("#left .list")).toEqual([0.5, 1]);
  await scrollTo("#left .list", { top: 99999 });
  expect(await shades("#left .list")).toEqual([1, 0]);
  await has("#right", "header");
  expect(await shades("#right .list")).toEqual([0, 0]);
  await click("#left .channel .open", "sales");
  await opens("#sales");
  expect(await shades("#scroll")).toEqual([0, 0]);
  await scrollTo("#scroll", { top: 300 });
  expect(await shades("#scroll")).toEqual([0, 1]); // the message that stays at the top has no shade over it
});

test("what comes into view in a row that goes to the side is out of the shade", async () => {
  await value(`${node("#right .agents > :nth-child(8) .agent")}.scrollIntoView({ block: "nearest", inline: "nearest" })`);
  expect(await value(`((row, one) => row.right - one.right)(${node("#right .agents")}.getBoundingClientRect(), ${node("#right .agents > :nth-child(8) .agent")}.getBoundingClientRect())`)).toBeGreaterThanOrEqual(40);
  await scrollTo("#right .agents", { left: 0 });
});

test("a code has its shade at the side, and the mouse selects its text", async () => {
  await scrollTo("#scroll", { top: 0 });
  await until(() => value('document.querySelector("#scroll").scrollTop === 0'), "it is at the beginning");
  expect(await shades("#thread .wide")).toEqual([0, 1]);
  const at = await value('(({ x, y }) => ({ x: x + 200, y: y + 18 }))(document.querySelector("#thread .wide").getBoundingClientRect())');
  await mouse("mouseMoved", at, "none");
  await mouse("mousePressed", at);
  await mouse("mouseMoved", { x: at.x - 90, y: at.y });
  expect(await value("String(getSelection())")).toContain("long()");
  await mouse("mouseReleased", { x: at.x - 90, y: at.y });
  expect(await left("#thread .wide")).toBe(0);
});

test("the mouse drags a code and a table from where they have no text", async () => {
  guri.send(`\`\`\`\nshort\n${"long(); ".repeat(60)}\n\`\`\`\n\n| ${Array.from({ length: 30 }, (_, i) => `column ${i}`).join(" | ")} |\n|${"---|".repeat(30)}`, { channel: guri.channelId("sales"), author: "emilia" });
  await value('document.querySelector("#scroll").scrollTop = 1e9'); // only what is near is drawn
  await has("#thread table", "column 29");
  const last = (what) => `[...document.querySelectorAll("#thread ${what}")].at(-1).closest(".wide")`;
  const [code, table] = [last("pre"), last("table")];
  await value(`${code}.scrollIntoView({ block: "center" })`);
  const inCode = await value(`(({ x, y }) => ({ x: x + 300, y: y + 18 }))(${code}.getBoundingClientRect())`); // at the right of the short line
  const inTable = await value(`(({ right, y, height }) => ({ x: right - 10, y: y + height / 2 }))(${table}.querySelectorAll("th")[4].getBoundingClientRect())`);
  for (const [box, at] of [[code, inCode], [table, inTable]]) {
    await mouse("mouseMoved", at, "none");
    expect(await value(`getComputedStyle(${box}).cursor`)).toBe("grab");
    await drag(at, -80);
    expect(await value(`${box}.scrollLeft`)).toBe(80);
    expect(await value("String(getSelection())")).toBe("");
  }
  await value(`${code}.scrollTo({ left: 0 })`);
  await drag({ x: inCode.x, y: inCode.y + 20 }, -80);
  expect(await value(`[${code}.scrollLeft, ${code}.classList.contains("draggable")].join()`)).toBe("0,false");
  expect(await value("String(getSelection())")).toContain("long");
});

test("the left sidebar of a phone has its shade over the person, and at the top when it goes down", async () => {
  const phone = (is) => until(() => value(`document.documentElement.hasAttribute("data-phone") === ${is}`), "a phone or not");
  await scrollTo("#left .list", { top: 0 }); // a drawer goes back to where its list was
  expect(await shades("#left .list")).toEqual([0, 1]);
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 1, mobile: true });
  await phone(true);
  await click('#header [aria-label="Show the left sidebar"]');
  await has("#left .me");
  await scrollTo("#left .list", { top: 0 });
  expect(await shades("#left .list")).toEqual([0, 1]);
  await scrollTo("#left .list", { top: 99999 });
  expect(await shades("#left .list")).toEqual([1, 0]);
  await press("Escape");
  await gone("#left");
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await size(1300, 760);
  await phone(false);
  await has("#left");
});

test("the shades of a menu take no more room, and it still goes away", async () => {
  await size(1300, 170);
  await click("#header [aria-label^='What to do']");
  await has(".menu .item", "Rename");
  await still();
  expect(await shades(".menu")).toEqual([0, 1]);
  expect(await value(`(() => { const menu = ${node(".menu")}; const was = [...document.adoptedStyleSheets]; const all = menu.scrollHeight; const none = new CSSStyleSheet(); none.replaceSync(".menu::before, .menu::after { content: none !important; }"); document.adoptedStyleSheets = [...was, none]; const without = menu.scrollHeight; document.adoptedStyleSheets = was; return all - without; })()`)).toBe(0);
  await scrollTo(".menu", { top: 99999 });
  expect(await shades(".menu")).toEqual([1, 0]);
  await press("Escape");
  await until(() => value('!document.querySelector(".menu")'), "the menu is not in the page");
  await size(1300, 760);
});

test("a shade is a darker tone of its surface, painted over the content with its line, the same down and to the side", async () => {
  const styles = (selector, part) => value(`(({ borderImageSource, borderImageOutset }) => [borderImageSource, borderImageOutset])(getComputedStyle(${node(selector)}, "${part}"))`);
  const colors = (image) => image.match(/(?:oklab|color)\([^)]*\)/g);
  const down = await styles("#left .list", "::after");
  const [line, ...turn] = colors(down[0]);
  const across = await styles("#right .agents", "::after");
  expect(colors(across[0]).slice(-turn.length)).toEqual(turn); // before them is the line that parts it from its button
  expect(line).not.toBe(turn[0]);
  expect([down[1], across[1]].map((outset) => outset.includes("40px"))).toEqual([true, true]);
  expect(await value(`["#left .list", "#right .agents"].map((one) => getComputedStyle(document.querySelector(one)).maskImage)`)).toEqual(["none", "none"]);
  const lines = () => value(`getComputedStyle(${node("#right .agents")}).getPropertyValue("--thick")`);
  expect(await lines()).toBe("1px");
  const shown = await value(`document.querySelectorAll("#right .agents > :nth-child(n + 3)").length`);
  expect(shown).toBeGreaterThan(5);
  await value(`document.querySelectorAll("#right .agents > :nth-child(n + 3)").forEach((one) => { one.style.display = "none"; })`);
  await until(async () => await lines() === "0px", "without more at the side there is no line");
  expect(await shades("#right .agents")).toEqual([0, 0]);
  await value(`document.querySelectorAll("#right .agents > :nth-child(n + 3)").forEach((one) => { one.style.display = ""; })`);
});

test("the mouse drags the agents, and only a click chooses one", async () => {
  const at = await middle("#right .agents > :nth-child(4) .agent");
  expect(await shades("#right .agents")).toEqual([0, 1]);
  await drag(at, -100);
  expect(await left("#right .agents")).toBe(100);
  expect(await shades("#right .agents")).toEqual([1, 1]);
  expect(await value('document.querySelector("#right .agent").ariaPressed')).toBe("true");
  expect(await value(`getComputedStyle(${node("#right .agent")}).cursor`)).toBe("grab");
  await drag(await middle("#right .agents > :nth-child(6) .agent"), 4);
  await until(() => value('document.querySelector("#right .agents > :nth-child(6) .agent").ariaPressed === "true"'), "a small move is a click");
  await click("#right .agent", "All");
});

test("what is let go while it moves goes on a little, but not with less motion", async () => {
  const from = async () => {
    await scrollTo("#right .agents", { left: 0 });
    await drag(await middle("#right .agents > :nth-child(5) .agent"), -60, { stops: false });
    await Bun.sleep(900);
    return left("#right .agents");
  };
  expect(await from()).toBeGreaterThan(62);
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  expect(await from()).toBe(60);
  await cdp("Emulation.setEmulatedMedia", { features: [] });
});

test("the board goes with the mouse without opening a card, and says so only when there is more", async () => {
  await size(1500, 760); // the four columns fit beside the two sidebars
  await click("#left .view-link .open", "Board");
  await has(".goal-card");
  await mouse("mouseMoved", await middle(".goal-card"), "none");
  expect(await value('document.querySelector("#center").classList.contains("draggable")')).toBe(false);
  await size(800, 760);
  await gone("#right");
  await mouse("mouseMoved", await middle(".board"), "none");
  const at = await middle(".goal-card");
  await drag(at, -120);
  expect(await left("#center")).toBe(120);
  expect(await value('document.querySelector("#center").checkVisibility()')).toBe(true);
  await scrollTo("#center", { left: 0 });
  await click(".goal-card");
  await gone("#center");
  expect(errors).toEqual([]);
});

test("nothing of the page scrolls without its shade", async () => {
  const bare = await value(`(() => {
    const rulesOf = (rules) => [...rules].flatMap((rule) => [...(rule.style ? [rule] : []), ...(rule.cssRules ? rulesOf(rule.cssRules) : [])]);
    const scrolls = [...document.styleSheets].flatMap(({ cssRules }) => rulesOf(cssRules)).filter(({ selectorText, style }) => selectorText && [style.overflowX, style.overflowY].some((one) => /auto|scroll/.test(one)));
    /** An element for what the selector says, with the ones that it is in. */
    const made = (selector) => selector.trim().split(/ +/).reduce((parent, part) => {
      const one = document.createElement(part.match(/^[a-z-]+/)?.[0] ?? "div");
      for (const [, sign, name] of part.matchAll(/([#.])([\\w-]+)/g)) sign === "#" ? one.id = name : one.classList.add(name);
      return parent.appendChild(one);
    }, document.body.appendChild(document.createElement("section")));
    return scrolls.flatMap(({ selectorText }) => selectorText.split(",")).filter((selector) => {
      const one = made(selector);
      const has = getComputedStyle(one, "::before").animationName === "edge" || one.matches(".of-board");
      document.body.lastChild.remove();
      return !has;
    });
  })()`);
  expect(bare).toEqual([".rubric", "#field.rubric"]); // the field has it in its box
});
