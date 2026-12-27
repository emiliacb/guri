/** The order of the conversations in the sidebar, in the page, in the terminal and in the window: with the mouse and with the keys. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { findProgram } from "../../plugins/desktop/window.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { DOWN, LEFT, UP, createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const terminal = createTerminal(guri);
const { boxOf, cdp, click, has, mouse, press, shows, still, value } = browser;

const say = (name) => guri.dispatch({ channel: guri.enter(`@${name}`, "emilia"), author: "emilia", content: { text: "hello" } });
/** All the conversations go by time again. */
async function reset() {
  for (const name of ["helper", "ana", "guri"]) {
    await Bun.sleep(3);
    say(name);
  }
}
const order = () => guri.channelsOf("emilia").filter(({ path }) => /^[a-z]+\/emilia$/.test(path)).map(({ path }) => path.split("/")[0]).join(" ");
const isOrder = (wanted) => until(() => order() === wanted, order);

beforeAll(async () => {
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  for (const name of ["sales", "website"]) guri.create(name, "emilia");
  await reset();
  await terminal.open();
  await browser.open();
  await browser.login();
}, 40_000);
afterAll(async () => {
  terminal.screen.kill();
  await browser.close();
});

/** Takes a row of the page to a place and lets it go. */
async function drag(name, to) {
  await still();
  const start = await boxOf(name);
  await mouse("mousePressed", start);
  await mouse("mouseMoved", { ...start, y: start.y - 8 });
  await mouse("mouseMoved", { ...start, y: to });
  await mouse("mouseReleased", { ...start, y: to });
}
const titleAt = () => value(`(({ top, height }) => top + height / 2)(document.querySelector("#left .part-top:has([aria-label='Direct messages'])").getBoundingClientRect())`);

test("in the page the last conversation goes first, and the one that is dragged stays until the next message", async () => {
  await shows("direct", "guri,ana,helper");
  await drag("helper", (await boxOf("guri")).y - 6);
  await shows("direct", "helper,guri,ana");
  await drag("ana", await titleAt());
  await shows("direct", "ana,helper,guri");
  expect(order()).toBe("ana helper guri");
  say("guri");
  await shows("direct", "guri,ana,helper");
});

test("a right click in the middle of a drag ends it", async () => {
  await reset();
  await shows("direct", "guri,ana,helper");
  await still();
  const start = await boxOf("helper");
  await mouse("mousePressed", start);
  await mouse("mouseMoved", { ...start, y: start.y - 8 });
  const there = { ...start, y: await titleAt() };
  await mouse("mouseMoved", there);
  await has(".row.dragged", "helper");
  await mouse("mousePressed", there, "right");
  expect(await value('document.querySelector("#left .dragged")?.className ?? ""')).toBe("");
  await mouse("mouseReleased", there, "right");
  await mouse("mouseReleased", there);
  await Bun.sleep(100);
  expect(order()).toBe("guri ana helper");
});

test("the keys of the terminal do the same", async () => {
  await reset();
  await isOrder("guri ana helper");
  await terminal.press(LEFT);
  await until(async () => { if (terminal.chosen()?.includes("@guri")) return true; await terminal.press(DOWN); return false; });
  await terminal.press("m", DOWN);
  await isOrder("ana guri helper");
  await terminal.press(UP);
  await isOrder("guri ana helper");
  await terminal.press(UP); // there is nothing over the first one
  await Bun.sleep(100);
  expect(order()).toBe("guri ana helper");
  await terminal.press("\r", "\x1b");
});

test("in the page the only part of the right sidebar leaves it when it is let go, and not before", async () => {
  await browser.cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  const centre = (what) => value(`(({ left, width, top, height }) => ({ x: Math.round(left + width / 2), y: Math.round(top + height / 2), width }))(document.querySelector(${JSON.stringify(what)}).getBoundingClientRect())`);
  await still();
  const from = await centre("#right .part-top");
  expect(from.y).toBe(26); // on the line of the header
  const before = await centre("#field");
  const to = { x: 120, y: 500 };
  await mouse("mousePressed", from);
  for (let i = 1; i <= 10; i++) await mouse("mouseMoved", { x: from.x + (to.x - from.x) * i / 10, y: from.y + (to.y - from.y) * i / 10 });
  await Bun.sleep(700);
  expect(await centre("#field")).toEqual(before);
  await mouse("mouseReleased", to);
  await until(async () => (await centre("#field")).x > before.x + 50, "the conversation has the room");
  await guri.call("PUT /sidebars", {}, { person: "emilia" });
  guri.onChange();
});

const at = (words) => { const rows = terminal.seen().split("\n"); const y = rows.findIndex((row) => row.includes(words)); return `${rows[y].indexOf(words) + 2};${y + 1}`; };
const [PRESS, MOVE, LEAVE] = [(to) => `\x1b[<0;${to}M`, (to) => `\x1b[<32;${to}M`, (to) => `\x1b[<0;${to}m`];

test("in the terminal the mouse does it too, and a right click or Escape in the middle ends it", async () => {
  await reset();
  await Bun.sleep(300); // it is drawn once for each message
  await terminal.drag("@guri", "@helper");
  await isOrder("ana helper guri");
  const [own, other] = [at("@helper"), at("@ana")];
  await terminal.press(PRESS(own), MOVE(other), `\x1b[<2;${other}M`, `\x1b[<2;${other}m`, LEAVE(other));
  await terminal.press(PRESS(own), MOVE(other), "\x1b", MOVE(other), LEAVE(other));
  await Bun.sleep(100);
  expect(order()).toBe("ana helper guri");
  expect(terminal.seen()).not.toContain("Notify me of");
});

test("in the terminal the favorites are ordered with the mouse and with the keys", async () => {
  const favorites = () => guri.config.sidebars.emilia.favorites;
  const [sales, website] = ["sales", "website"].map((name) => guri.channelId(name));
  for (const channel of [sales, website]) await guri.call("PATCH /channels/:channel", { channel, favorite: true }, { person: "emilia" });
  const are = (...wanted) => until(() => favorites().join() === wanted.join(), () => `${favorites()} and not ${wanted}`);
  await until(() => terminal.listed().filter((row) => row === "#sales").length === 2);
  await terminal.drag("#sales", "#website");
  await are(website, sales);
  await terminal.press("\x1b", LEFT);
  await until(async () => { await terminal.press(UP); return terminal.chosen()?.includes("#website") && terminal.seen().includes("Favorites · Enter opens it"); });
  await terminal.press("m", DOWN);
  await are(sales, website);
  await terminal.press("\r", "\x1b");
});

describe.skipIf(!findProgram())("in the window", () => {
  const desktop = createDesktop(guri, undefined, ["1000", "700"]);
  const ids = (names) => names.map((name) => guri.channelId(name));
  const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
  const rows = async () => all((await desktop.ask({ tree: true })).tree).filter(({ role }) => role === "button").map(({ name, bounds: [x, y, w, h] }) => ({ name, x: x + w / 2, y: y + h / 2 }));
  /** Takes the row of that name to where another one is, a bit over its middle or below it. */
  async function pull(name, other, by, at = 0) {
    await until(async () => !(await desktop.ask({})).moves, "it is still");
    const found = await rows();
    const [{ x, y }, to] = [name, other].map((one) => found.filter((row) => row.name === one)[at]);
    await desktop.ask({ do: "down", x, y });
    await desktop.ask({ do: "move", x, y: y + (to.y - y) / 2 });
    await desktop.ask({ do: "move", x, y: to.y + by });
    if (process.env.SHOTS) await desktop.ask({ picture: `${process.env.SHOTS}/window-${name}-${at}.png` });
    await desktop.ask({ do: "up", x, y: to.y + by });
  }

  beforeAll(async () => {
    await reset();
    for (const channel of ids(["sales", "website"])) guri.editChannel(channel, { favorite: false }, "emilia"); // each name is then in one row
    await desktop.open();
    await desktop.login();
    await until(async () => (await rows()).some(({ name }) => name === "@helper"), desktop.shown);
  }, 20_000);
  afterAll(() => {
    desktop.stop();
    desktop.close();
  });

  test("the mouse orders the conversations too, and a click still opens", async () => {
    await isOrder("guri ana helper");
    await pull("@helper", "@guri", -4);
    await isOrder("helper guri ana");
    await pull("@helper", "@ana", 6);
    await isOrder("guri ana helper");
    await desktop.press(`row ${guri.enter("@ana", "emilia")}`);
    await until(() => desktop.said("title") === "@ana", () => desktop.said("title"));
  });

  test("and the channels, which do not leave their part", async () => {
    const channels = () => guri.channelsOf("emilia").map(({ path }) => path).filter((path) => ["sales", "website"].includes(path)).join(" ");
    const [first, last] = channels().split(" ");
    await pull(`#${last}`, `#${first}`, -4);
    await until(() => channels() === `${last} ${first}`, channels);
    await pull(`#${last}`, "@helper", 6);
    await until(() => channels() === `${first} ${last}`, channels);
    await isOrder("guri ana helper");
  });

  test("and the favorites", async () => {
    const favorites = () => guri.config.sidebars.emilia.favorites;
    const isKept = (names) => until(() => favorites().join() === ids(names).join(), () => `${favorites()} and not ${ids(names)}`);
    for (const channel of ids(["sales", "website"])) guri.editChannel(channel, { favorite: true }, "emilia");
    guri.onChange();
    await until(async () => (await rows()).filter(({ name }) => name === "#website").length === 2, desktop.shown);
    const kept = favorites().map((id) => id === ids(["sales"])[0] ? "sales" : "website");
    await pull(`#${kept[1]}`, `#${kept[0]}`, -4);
    await isKept(kept.toReversed());
    await pull(`#${kept[1]}`, `#${kept[0]}`, 6);
    await isKept(kept);
  });
});

test("nothing failed in the page", () => expect(browser.errors).toEqual([]));
