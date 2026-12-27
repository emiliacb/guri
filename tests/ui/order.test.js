/** The order of the conversations in the sidebar, in the page, in the terminal and in the window: with the mouse, with the keys and with the menu. */
import { afterAll, beforeAll, expect, test } from "bun:test";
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
const shot = async (name) => { if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/${name}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64")); };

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

/** Takes a row of the page to a place, waits there, and lets it go. */
async function drag(name, to, wait = 0) {
  await still();
  const start = await boxOf(name);
  await mouse("mousePressed", start);
  await mouse("mouseMoved", { ...start, y: start.y - 8 });
  await mouse("mouseMoved", { ...start, y: to });
  await Bun.sleep(wait);
  if (wait > 500) {
    await has(".row.pins", name);
    await shot("holding");
  }
  await mouse("mouseReleased", { ...start, y: to });
}
const titleAt = () => value('(({ top, height }) => top + height / 2)([...document.querySelectorAll("#left .plain")][1].getBoundingClientRect())');

test("in the page the last conversation goes first, and the one that is dragged stays until the next message", async () => {
  await shows("direct", "guri,ana,helper");
  await drag("helper", (await boxOf("guri")).y - 6);
  await shows("direct", "helper,guri,ana");
  await drag("ana", await titleAt()); // it was not there for long enough
  await shows("direct", "ana,helper,guri");
  expect(order()).toBe("ana helper guri");
  say("guri");
  await shows("direct", "guri,ana,helper");
});

test("in the page one that is held over the title is pinned, and it is not when it is taken out of there", async () => {
  await drag("helper", await titleAt(), 650);
  await shows("direct", "helper,guri,ana");
  await has("#left .row.pinned", "helper");
  say("ana");
  await shows("direct", "helper,ana,guri");
  await shot("pinned");
  await still();
  await drag("helper", (await boxOf("guri")).y + 12);
  await shows("direct", "ana,guri,helper");
  expect(order()).toBe("ana guri helper");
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
  await has(".row.holding", "helper");
  await mouse("mousePressed", there, "right");
  expect(await value('document.querySelector("#left :is(.dragged, .holding, .pins)")?.className ?? ""')).toBe("");
  await mouse("mouseReleased", there, "right");
  await mouse("mouseReleased", there);
  await Bun.sleep(100);
  expect(order()).toBe("guri ana helper");
});

test("one that is dragged past the end is out of the pinned ones, also when all of them are", async () => {
  await reset();
  for (const name of ["helper", "ana", "guri"]) guri.editChannel(guri.enter(`@${name}`, "emilia"), { pinned: true }, "emilia");
  await shows("direct", "guri,ana,helper");
  await still();
  await drag("guri", (await boxOf("helper")).y + 40);
  await isOrder("ana! helper! guri");
  guri.editChannel(guri.enter("@guri", "emilia"), { pinned: true }, "emilia");
  await shows("direct", "guri,ana,helper");
  await still();
  await drag("helper", (await boxOf("helper")).y + 6);
  await Bun.sleep(100);
  expect(order()).toBe("guri! ana! helper!");
});

test("the menu of the page pins one, and the keys of the terminal order them", async () => {
  await reset();
  await shows("direct", "guri,ana,helper");
  await still();
  for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, await boxOf("ana"), "right");
  await click(".menu .item", "Pin");
  await isOrder("ana! guri helper");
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

test.skipIf(!findProgram())("in the window the mouse does it too, and a click still opens", async () => {
  await reset();
  const desktop = createDesktop(guri, undefined, ["1000", "700"]);
  await desktop.open();
  await desktop.login();
  await desktop.sees("website");
  const keys = Object.fromEntries(["guri", "ana", "helper"].map((name) => [name, guri.enter(`@${name}`, "emilia")]));
  const all = () => desktop.nodes().filter(({ key }) => /^row \d+$/.test(key ?? "")).map(({ key }) => Number(key.slice(4)));
  const LINE = 32;
  await until(() => all().length >= 6);
  const links = () => desktop.nodes().filter(({ key }) => key?.startsWith("row link")).length;
  const STEP = LINE + 2;
  const yOf = (name) => 52 + links() * STEP + 8 + STEP + all().indexOf(keys[name]) * STEP + 12 + STEP + LINE / 2; // below guri, the links and the two titles
  const title = () => yOf("guri") - STEP;
  const pull = async (name, to, wait = 0) => {
    const from = yOf(name);
    await desktop.ask({ do: "down", x: 60, y: from });
    await desktop.ask({ do: "move", x: 60, y: from + (to - from) / 2 });
    await desktop.ask({ do: "move", x: 60, y: to });
    if (wait) await until(() => desktop.nodes().some((node) => node.t === "icon" && node.name === "pin" && node.color === "accent"), "it can be let go");
    if (wait && process.env.SHOTS) await desktop.ask({ picture: `${process.env.SHOTS}/window.png` });
    await desktop.ask({ do: "up", x: 60, y: to });
  };
  await pull("helper", yOf("guri") - 4);
  await isOrder("helper guri ana");
  await desktop.press(`row ${keys.ana}`);
  await until(() => desktop.said("title") === "@ana", () => desktop.said("title"));
  await reset();
  await Bun.sleep(300);
  await desktop.ask({}); // or the rows would still be on their way
  await pull("helper", title(), 600);
  await isOrder("helper! guri ana");
  await desktop.stop();
  desktop.close();
});

test("nothing failed in the page", () => expect(browser.errors).toEqual([]));
