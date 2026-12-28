/** What says that there is more, and the mouse that drags what scrolls to the side. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addPlugin, addChats, addViews, createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, mouse, open, opens, press, still, value } = createBrowser(guri);
const node = (selector) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.checkVisibility())`;
const scrollTo = (selector, to) => value(`${node(selector)}.scrollTo(${JSON.stringify(to)})`);
/** What it fades at each side, in px. @param {string} [part] the strip of one with a border */
const fades = (selector, sides = ["start", "end"], part = "") => value(`(async () => { for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame); return ${JSON.stringify(sides)}.map((side) => parseFloat(getComputedStyle(${node(selector)}, "${part}" && (side === "start" ? "::before" : "::after")).getPropertyValue("--fade-" + side))); })()`);
const strips = (selector) => fades(selector, undefined, "strips");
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

test("what scrolls fades only at the side where there is more, as much as what is hidden", async () => {
  expect(await fades("#left .list")).toEqual([0, 24]);
  await scrollTo("#left .list", { top: 10 });
  expect(await fades("#left .list")).toEqual([10, 24]);
  await scrollTo("#left .list", { top: 99999 });
  expect(await fades("#left .list")).toEqual([24, 0]);
  await has("#right", "header");
  expect(await fades("#right .list")).toEqual([0, 0]);
  await click("#left .channel .open", "sales");
  await opens("#sales");
  expect(await fades("#scroll")).toEqual([0, 0]); // the message that stays at its top is not faded
  await scrollTo("#scroll", { top: 300 });
  expect(await fades("#scroll")).toEqual([0, 0]); // and the field cuts the ones that go below it
});

test("what comes into view in a row that goes to the side is out of the fade", async () => {
  await value(`${node("#right .agents > :nth-child(8) .agent")}.scrollIntoView({ block: "nearest", inline: "nearest" })`);
  expect(await value(`((row, one) => row.right - one.right)(${node("#right .agents")}.getBoundingClientRect(), ${node("#right .agents > :nth-child(8) .agent")}.getBoundingClientRect())`)).toBeGreaterThanOrEqual(16);
  await scrollTo("#right .agents", { left: 0 });
});

test("the ring of what the keys are on is inside what fades", async () => {
  await press("Tab");
  expect(await value(`(() => { const code = document.createElement("code"); const box = document.createElement("div"); code.tabIndex = 0; box.className = "dialog"; box.append(code); document.body.append(box); code.focus(); const { outlineStyle, outlineOffset } = getComputedStyle(code); box.remove(); document.querySelector("#field").focus(); return [outlineStyle, outlineOffset].join(); })()`)).toBe("solid,-2px");
});

test("a code fades to the side, and the mouse selects its text", async () => {
  await scrollTo("#scroll", { top: 0 });
  await until(() => value('document.querySelector("#scroll").scrollTop === 0'), "it is at the beginning");
  expect(await fades("#thread .wide", ["left", "right"])).toEqual([0, 16]);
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

test("the left sidebar of a phone fades over the person, and at the top when it goes down", async () => {
  const both = () => value('(async () => { for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame); return ["start", "end"].map((side) => getComputedStyle(document.querySelector("#left .list")).getPropertyValue("--fade-" + side)); })()');
  const phone = (is) => until(() => value(`document.documentElement.hasAttribute("data-phone") === ${is}`), "a phone or not");
  await scrollTo("#left .list", { top: 0 }); // a drawer goes back to where its list was
  expect(await fades("#left .list")).toEqual([0, 24]);
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 1, mobile: true });
  await phone(true);
  await click('#header [aria-label="Show the left sidebar"]');
  await has("#left .me");
  await scrollTo("#left .list", { top: 0 });
  expect(await both()).toEqual(["0px", "24px"]);
  await scrollTo("#left .list", { top: 99999 });
  expect(await both()).toEqual(["24px", "0px"]);
  await press("Escape");
  await gone("#left");
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await size(1300, 760);
  await phone(false);
  await has("#left");
});

test("a box with a border fades what is in it, takes no more room and still goes away", async () => {
  await size(1300, 170);
  await click("#header [aria-label^='What to do']");
  await has(".menu .item", "Rename");
  await still();
  expect(await strips(".menu")).toEqual([0, 24]);
  expect(await value(`(() => { const menu = ${node(".menu")}; const was = [...document.adoptedStyleSheets]; const all = menu.scrollHeight; const none = new CSSStyleSheet(); none.replaceSync(".menu::before, .menu::after { content: none !important; }"); document.adoptedStyleSheets = [...was, none]; const without = menu.scrollHeight; document.adoptedStyleSheets = was; return all - without; })()`)).toBe(0);
  await scrollTo(".menu", { top: 99999 });
  expect(await strips(".menu")).toEqual([24, 0]);
  await press("Escape");
  await until(() => value('!document.querySelector(".menu")'), "the menu is not in the page");
  await size(1300, 760);
});

test("the mouse drags the agents, and only a click chooses one", async () => {
  const at = await middle("#right .agents > :nth-child(4) .agent");
  expect(await fades("#right .agents", ["left", "right"])).toEqual([0, 16]);
  await drag(at, -100);
  expect(await left("#right .agents")).toBe(100);
  expect(await fades("#right .agents", ["left", "right"])).toEqual([16, 16]);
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

test("nothing of the page scrolls without its fade", async () => {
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
      const has = [undefined, "::before"].some((part) => getComputedStyle(one, part).animationName.includes("fade-"));
      document.body.lastChild.remove();
      return !has;
    });
  })()`);
  expect(bare).toEqual([".rubric"]); // each one says where it is: #field
});
