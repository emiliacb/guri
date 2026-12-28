/** The order of the conversations and the favorites in the column, when Channels and Favorites are among the links: in the page, in the terminal and in the window. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { findProgram } from "../../plugins/desktop/window.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const terminal = createTerminal(guri);
const { has, mouse, still, value } = browser;
const [PRESS, MOVE, LEAVE] = [(to) => `\x1b[<0;${to}M`, (to) => `\x1b[<32;${to}M`, (to) => `\x1b[<0;${to}m`];

beforeAll(async () => {
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  for (const name of ["sales", "website"]) guri.create(name, "emilia");
  for (const name of ["helper", "ana", "guri"]) {
    await Bun.sleep(3);
    guri.dispatch({ channel: guri.enter(`@${name}`, "emilia"), author: "emilia", content: { text: "hello" } });
  }
  await terminal.open();
  await browser.open();
  await browser.login();
  await browser.cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 800, deviceScaleFactor: 1, mobile: false }); // with room for the column
}, 40_000);
afterAll(async () => {
  terminal.screen.kill();
  await browser.close();
});

async function unlink() {
  for (const id of guri.config.sidebars?.emilia?.favorites ?? []) guri.editChannel(id, { favorite: false }, "emilia");
  await guri.call("PUT /sidebars", {}, { person: "emilia" });
}
/** Channels and Favorites among the links, so what they have is in the column. */
async function link() {
  await unlink();
  for (const part of ["channels", "favorites"]) await guri.call("PATCH /sidebars", { part, side: "left", before: "GET /board", link: true }, { person: "emilia" });
}
/** Favorites, which is empty, as a tab of Channels. */
async function together() {
  await unlink();
  await guri.call("PATCH /sidebars", { part: "favorites", with: "channels" }, { person: "emilia" });
}
const channels = () => guri.channelsOf("emilia").map(({ path }) => path).filter((path) => ["sales", "website"].includes(path)).join(" ");
const kept = () => (guri.config.sidebars.emilia?.favorites ?? []).map((id) => guri.channelPath(id)).join(" ");
const areKept = (wanted) => until(() => kept() === wanted, () => `${kept()} and not ${wanted}`);

describe("with Channels and Favorites among the links", () => {
  beforeEach(link);
  afterAll(async () => {
    await terminal.press("\x1b");
    await unlink();
  });

  test("the rows of the column are carried in the page as the ones of a sidebar, and it begins at its top", async () => {
    const at = (selector, name) => value(`(({ left, top, height }) => ({ x: left + 40, y: top + height / 2 }))([...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.checkVisibility() && one.textContent.includes(${JSON.stringify(name)})).getBoundingClientRect())`);
    async function carry(from, to, by = 0) {
      await still();
      const start = await at(...from);
      await mouse("mousePressed", start);
      await mouse("mouseMoved", { x: start.x, y: start.y - 8 });
      await Bun.sleep(100);
      await still();
      const there = await at(...to);
      await mouse("mouseMoved", { x: there.x, y: there.y + by });
      await mouse("mouseReleased", { x: there.x, y: there.y + by });
    }
    const [row, title] = [".column .row", "#left .part-top"];
    const titles = () => value(`[...document.querySelectorAll("#left .part-top")].filter((one) => one.checkVisibility()).toSorted((one, other) => one.getBoundingClientRect().top - other.getBoundingClientRect().top).map((one) => one.textContent.trim())`);
    await browser.click(title, "Channels");
    await has(row, "website");
    const [first, last] = channels().split(" ");
    await carry([row, last], [row, first], -4);
    await until(() => channels() === `${last} ${first}`, channels);
    await carry([row, "sales"], [title, "Favorites"]);
    await areKept("sales");
    await value('document.querySelector(".column .listing").style.minHeight = "3000px", document.querySelector(".column:not([hidden])").scrollTop = 200');
    await browser.click(title, "Favorites");
    await has(row, "sales");
    expect(await value('document.querySelector(".column:not([hidden])").scrollTop')).toBe(0);
    await value('document.querySelector(".column .listing").style.minHeight = ""');
    await carry([row, "sales"], ["#left .row", "helper"]);
    await areKept("");
    await until(async () => !(await titles()).includes("Favorites") && await value('!document.querySelector(".column").checkVisibility()'), titles);
    await carry(["#left .row", "helper"], [title, "Favorites"]);
    await areKept("helper/emilia");
    await still();
    expect((await titles()).slice(0, 3)).toEqual(["Channels", "Favorites", "Board"]);
    await browser.click(title, "Favorites");
    await has(row, "helper");
    await carry(["#left .row", "ana"], [row, "helper"], -4);
    await areKept("ana/emilia helper/emilia");
    await carry([row, "ana"], [row, "helper"], 6);
    await areKept("helper/emilia ana/emilia");

    await together();
    const [side, tab] = ["#left .row", "#left .part-tab"];
    await until(async () => !(await titles()).some((one) => one.includes("Favorites")) && channels(), titles);
    await has(side, "website");
    const [over, below] = channels().split(" ");
    await carry([side, below], [side, over], -4);
    await until(() => channels() === `${below} ${over}`, channels);
    expect(kept()).toBe("");
    await carry([side, "sales"], [tab, "Favorites"]);
    await areKept("sales");
  }, 15_000);

  test("and in the terminal", async () => {
    /** Where a text is, from a column of the screen on, and not in the tabs of the agents, which have the same names. */
    const spot = (words, from = 0) => { const rows = terminal.seen().split("\n"); const y = rows.findIndex((row) => row.indexOf(words, from) >= 0 && !row.includes(" All ")); return y < 0 ? undefined : `${rows[y].indexOf(words, from) + 2};${y + 1}`; };
    const sees = (...what) => until(() => spot(...what), terminal.seen);
    const carry = async (from, to) => terminal.press(PRESS(from), MOVE(to), LEAVE(to));
    /** To Favorites, which is there only while something is carried. */
    async function favor(from) {
      await terminal.press(PRESS(from), MOVE(spot("Board")));
      await sees("Favorites");
      await terminal.press(MOVE(spot("Favorites")), LEAVE(spot("Favorites")));
    }
    const wide = terminal.seen().split("\n").find((row) => row.includes("│")).indexOf("│");
    await until(() => { const rows = terminal.listed(); const at = rows.findIndex((row) => row.endsWith("Channels")); return at >= 0 && at < rows.indexOf("╥ Board") && !rows.includes("#sales"); }, terminal.seen);
    await terminal.press(PRESS(spot("Channels")), LEAVE(spot("Channels")));
    await sees("#website", wide);
    const [first, last] = channels().split(" ");
    await carry(spot(`#${last}`, wide), spot(`#${first}`, wide));
    await until(() => channels() === `${last} ${first}`, channels);
    await favor(spot("#sales", wide));
    await areKept("sales");
    await terminal.press(PRESS(spot("Favorites")), LEAVE(spot("Favorites")));
    await until(() => !spot("#website", wide) && spot("#sales", wide), terminal.seen);
    await carry(spot("#sales", wide), spot("Direct messages"));
    await areKept("");
    await until(() => !spot("Favorites"), terminal.seen);
    await favor(spot("helper"));
    await areKept("helper/emilia");
    await terminal.press(PRESS(spot("Favorites")), LEAVE(spot("Favorites")));
    await sees("helper", wide);
    await carry(spot("ana"), spot("helper", wide));
    await areKept("ana/emilia helper/emilia");
    await until(() => spot("ana", wide) && spot("helper", wide), terminal.seen);
    await carry(spot("ana", wide), spot("helper", wide));
    await areKept("helper/emilia ana/emilia");
    await carry(spot("Board"), spot("helper", wide)); // a part goes nowhere there
    await Bun.sleep(100);
    expect(guri.config.sidebars.emilia.places.left.flat()).toContain("GET /board");

    await together();
    await until(() => !spot("Favorites") && spot("#sales") && spot("#website"), terminal.seen);
    const [over, below] = channels().split(" ");
    const there = spot(`#${over}`);
    await terminal.press(PRESS(spot(`#${below}`)), MOVE(there));
    await sees("›"); // Favorites is there, for the next move
    await terminal.press(MOVE(there), LEAVE(there));
    await until(() => channels() === `${below} ${over}`, channels);
    expect(kept()).toBe("");
    await until(() => terminal.seen().indexOf(`#${below}`) < terminal.seen().indexOf(`#${over}`), terminal.seen);
    await terminal.press(PRESS(spot("#sales")), MOVE(spot("Board")));
    await sees("›"); // both titles do not fit
    await terminal.press(MOVE(spot("›").replace(/^\d+/, (at) => String(at - 1))));
    await sees("Favorites");
    await terminal.press(LEAVE(spot("Favorites")));
    await areKept("sales");
  }, 15_000);
});

describe.skipIf(!findProgram())("in the window", () => {
  const desktop = createDesktop(guri, undefined, ["1000", "700"]);
  const all = (node) => [node, ...(node.children ?? []).flatMap(all)];

  beforeAll(async () => {
    await link();
    await desktop.open();
    await desktop.login();
    await desktop.sees("helper");
  }, 20_000);
  afterAll(() => {
    desktop.stop();
    desktop.close();
  });

  test("the rows of the column are carried as the ones of a sidebar", async () => {
    const isStill = () => until(async () => !(await desktop.ask({ frames: 20 })).moves, "it is still");
    /** Where the last thing with a name is, which is the one of the column if both have it. */
    const spot = async (name) => all((await desktop.ask({ tree: true })).tree).filter((node) => node.name === name).map(({ bounds: [x, y, w, h] }) => ({ x: x + w / 2, y: y + h / 2 })).toSorted((one, other) => one.x - other.x);
    async function carry(name, to, by = 0, way = undefined) {
      await isStill();
      const { x, y } = (await spot(name)).at(-1);
      await desktop.ask({ do: "down", x, y });
      await desktop.ask({ do: "move", x, y: y - 12 });
      await isStill();
      if (way) await desktop.ask({ do: "move", ...await way() });
      await isStill();
      const there = await to();
      await desktop.ask({ do: "move", x: there.x, y: there.y + by });
      await isStill(); // what is under it can change by that
      await desktop.ask({ do: "up", x: there.x, y: there.y + by });
    }
    const [inColumn, inSide] = [-1, 0].map((at) => (name) => async () => (await spot(name)).at(at));
    await until(async () => !(await spot("#sales")).length, desktop.shown);
    await desktop.press("Channels");
    await until(async () => (await spot("#website")).length, desktop.shown);
    const [first, last] = channels().split(" ");
    await carry(`#${last}`, inColumn(`#${first}`), -4);
    await until(() => channels() === `${last} ${first}`, channels);
    await carry("#sales", inSide("Favorites"));
    await areKept("sales");
    await desktop.press("Favorites");
    await until(async () => !(await spot("#website")).length && (await spot("#sales")).length, desktop.shown);
    await carry("#sales", inSide("helper"));
    await areKept("");
    await until(async () => !(await spot("Favorites")).length, desktop.shown);
    await carry("helper", inSide("Favorites"));
    await areKept("helper/emilia");
    await desktop.press("Favorites");
    await until(async () => (await spot("helper")).length, desktop.shown);
    await carry("ana", inColumn("helper"), -4);
    await areKept("ana/emilia helper/emilia");
    await carry("ana", inColumn("helper"), 6);
    await areKept("helper/emilia ana/emilia");

    await together();
    await until(async () => !(await spot("Favorites")).length && (await spot("#sales")).length && (await spot("#website")).length, desktop.shown);
    const [over, below] = channels().split(" ");
    await carry(`#${below}`, inSide(`#${over}`), -4, inSide("Channels"));
    await until(() => channels() === `${below} ${over}`, channels);
    expect(kept()).toBe("");
    await carry("#sales", inSide("Favorites"));
    await areKept("sales");
  }, 20_000);
});

test("the sidebar that has only Favorites is not there while it is empty, and comes in the page for a row that is carried", async () => {
  await unlink();
  for (const [part, side] of [["favorites", "right"], ["agents", "left"]]) await guri.call("PATCH /sidebars", { part, side, before: null }, { person: "emilia" });
  const isRight = () => value('document.querySelector("#right").checkVisibility()');
  await until(async () => !await isRight(), "the right sidebar goes");
  await still();
  const { x, y } = await browser.boxOf("helper");
  await mouse("mousePressed", { x, y });
  await mouse("mouseMoved", { x, y: y - 8 });
  await has("#right", "Leave it here");
  await still();
  const there = await value('(({ left, top }) => ({ x: left + 40, y: top + 14 }))(document.querySelector("#right .part-of").getBoundingClientRect())');
  await mouse("mouseMoved", there);
  await mouse("mouseReleased", there);
  await areKept("helper/emilia");
  await unlink();
}, 15_000);

test("nothing failed in the page", () => expect(browser.errors).toEqual([]));
