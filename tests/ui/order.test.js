/** The order of the conversations in the sidebar, in the page, in the terminal and in the window: with the mouse, with the keys and with the menu. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { findProgram } from "../../plugins/desktop/window.js";
import { createDesktop } from "../desktop.js";
import { HOLD_MS } from "../../src/options.js";
import { createGateway, until } from "../setup.js";
import { DOWN, LEFT, UP, createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const terminal = createTerminal(guri);
const { boxOf, cdp, click, has, mouse, press, shows, still, value } = browser;

const say = (name) => guri.dispatch({ channel: guri.enter(`@${name}`, "emilia"), author: "emilia", content: { text: "hello" } });
/** All the conversations go by time again, and none is pinned. */
async function reset() {
  for (const name of ["helper", "ana", "guri"]) {
    guri.editChannel(guri.enter(`@${name}`, "emilia"), { pinned: false }, "emilia");
    await Bun.sleep(3);
    say(name);
  }
}
const order = () => guri.channelsOf("emilia").filter(({ path }) => /^[a-z]+\/emilia$/.test(path)).map(({ path, pinned }) => path.split("/")[0] + (pinned ? "!" : "")).join(" ");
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
  guri.editChannel(guri.enter("@ana", "emilia"), { pinned: true }, "emilia");
  await isOrder("ana! guri helper");
  await terminal.sees("★");
  await terminal.press(LEFT);
  await until(async () => { if (terminal.chosen()?.includes("@guri")) return true; await terminal.press(DOWN); return false; });
  await terminal.press("m", UP);
  await isOrder("ana! guri! helper");
  await terminal.press(DOWN);
  await isOrder("ana! guri helper");
  await terminal.press(UP, UP);
  await isOrder("guri! ana! helper");
  await terminal.press("\r", "\x1b");
});

test("in the terminal the mouse does it too", async () => {
  await reset();
  await Bun.sleep(300); // it is drawn once for each message
  await terminal.drag("Direct messages", "@guri"); // nothing is dragged from the title
  await isOrder("guri ana helper");
  await terminal.drag("@guri", "@helper");
  await isOrder("ana helper guri");
  const at = (words) => { const rows = terminal.seen().split("\n"); const y = rows.findIndex((row) => row.includes(words)); return `${rows[y].indexOf(words) + 2};${y + 1}`; };
  const [from, to] = [at("@guri"), at("Direct messages")];
  await terminal.press(`\x1b[<0;${from}M`, `\x1b[<32;${to}M`);
  await terminal.sees("Hold to pin…");
  await terminal.sees("Let go to pin");
  await terminal.press(`\x1b[<0;${to}m`);
  await isOrder("guri! ana helper");
  const [own, other] = [at("@helper"), at("@ana")];
  await terminal.press(`\x1b[<0;${own}M`, `\x1b[<32;${other}M`, `\x1b[<2;${other}M`, `\x1b[<2;${other}m`, `\x1b[<0;${other}m`);
  await Bun.sleep(100);
  expect([order(), terminal.seen().includes("Unpin")]).toEqual(["guri! ana helper", false]);
  expect(terminal.seen()).not.toContain("Notify me of");
  const needs = at("No chats with a goal yet");
  await terminal.press(`\x1b[<0;${at("@helper")}M`, `\x1b[<32;${needs}M`);
  await Bun.sleep(HOLD_MS + 100);
  expect(terminal.seen()).not.toMatch(/Hold to pin|Let go to pin/);
  await terminal.press(`\x1b[<0;${needs}m`);
  await isOrder("guri! ana helper");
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
