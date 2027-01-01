/** A routine, a file, a folder and a channel in Favorites: they go there with the mouse and with their menu, open from there what they open where they are, and go out. */
import { afterAll, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { at, openBoat, turnOn } from "../boat.js";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { findProgram } from "../../plugins/desktop/window.js";
import { serve } from "../../src/server.js";
import { newFolder } from "../folders.js";
import { addPlugin, addRoutine, newPort, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const boat = openBoat();
const guri = turnOn(boat);
guri.create("sales", "emilia");
addPlugin(guri.dir, "lines", 'export const list = () => ({ rows: [{ id: "note", title: "only a note", icon: "file" }, { id: "go", title: "go to sales", icon: "file", actions: [{ title: "go", path: "GET /channels/:channel", input: { channel: "sales" } }] }] });', {
  "GET /lines": { function: "list", by: "member", help: "it is for the tests", view: "Lines" },
});
guri.readPaths();
guri.saveConfig(guri.config = { ...guri.config, server: { listen: `127.0.0.1:${newPort()}` } });
guri.close = serve(guri);
const browser = createBrowser(guri);
const { click, gone, has, mouse, still, value } = browser;
const desktop = createDesktop(guri);
const terminal = createTerminal(guri);
const who = { ...at(guri), host: "boat" };
const kept = () => guri.config.sidebars?.emilia?.favorites ?? [];

setDefaultTimeout(60_000);
beforeAll(async () => {
  await guri.call("bash/run", { command: "echo 'twelve sales' > report.txt" }, who);
  await guri.call("file/share", { path: "report.txt" }, who);
  await guri.call("POST /files/folders", { name: "invoices" }, { person: "emilia" });
  await addRoutine(guri);
  await browser.open();
  await browser.cdp("Emulation.setDeviceMetricsOverride", { width: 1728, height: 900, deviceScaleFactor: 1, mobile: false }); // the column has room
  await browser.login();
}, 60_000);
afterAll(async () => {
  desktop.stop?.();
  terminal.screen?.kill();
  await browser.close();
  guri.close();
  boat.close();
});

const FAVORITES = ".part-of:has([aria-label='Favorites'])";
const CENTER = "#center .entry";
const downloaded = () => join(browser.downloads, "report.txt");
/** Each one with the link where it is, if it is not in the sidebar, its row there, and what is seen when it opens. */
const THINGS = [
  { name: "check the mail", link: "Routines", row: ".listing .row", opens: () => has("#beside", "check the mail") },
  { name: "report.txt", link: "Files", row: CENTER, opens: () => until(() => existsSync(downloaded()), "it is downloaded") },
  { name: "invoices", link: "Files", row: CENTER, opens: () => has("#center h1", "invoices") },
  { name: "sales", row: "#left .row", opens: () => browser.opens("sales") },
];

const middleOf = (selector, text) => value(`(({ x, y, width, height }) => ({ x: x + Math.min(60, width / 2), y: y + height / 2 }))([...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.checkVisibility() && one.textContent.includes(${JSON.stringify(text)})).getBoundingClientRect())`);
/** Takes a row with the mouse to a place, which can come only while something is carried. */
async function carry(row, name, to, title) {
  await has(row, name);
  await still();
  const start = await middleOf(row, name);
  await mouse("mousePressed", start);
  await mouse("mouseMoved", { ...start, y: start.y - 8 });
  await has(to, title);
  await Bun.sleep(400); // the parts go to their places
  const there = await middleOf(to, title);
  await mouse("mouseMoved", there);
  await mouse("mouseMoved", { ...there, y: there.y + 2 });
  await mouse("mouseReleased", there);
}
async function choose(row, name, option) {
  await has(row, name);
  await still();
  const place = await middleOf(row, name);
  for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, place, "right");
  await click(".menu .item", option);
}

async function opensFrom({ name, opens }) {
  rmSync(downloaded(), { force: true });
  await click("#left .view-link", "Board");
  await click(`${FAVORITES} .row .open`, name);
  await opens();
}

test.each(THINGS)("$name goes to Favorites with the mouse, opens from there and is taken out with the mouse", async (thing) => {
  const { name, link, row } = thing;
  if (link) await click("#left .view-link", link);
  await carry(row, name, ".part-top", "Favorites");
  await has(`${FAVORITES} .row`, name);
  expect(kept()).toHaveLength(1);
  await opensFrom(thing);
  await carry(`${FAVORITES} .row`, name, ".part-top", "Direct messages");
  await gone(`${FAVORITES} .row`, name);
  expect(kept()).toEqual([]);
});

test.each(THINGS)("$name goes to Favorites with its menu, opens from there and is taken out with the menu", async (thing) => {
  const { name, link, row } = thing;
  if (link) await click("#left .view-link", link);
  await choose(row, name, "Add to favorites");
  await has(`${FAVORITES} .row`, name);
  await opensFrom(thing);
  await choose(`${FAVORITES} .row`, name, "Remove from favorites");
  await gone(`${FAVORITES} .row`, name);
  expect(kept()).toEqual([]);
});

test("they have one order, are there when the page is opened again, and one whose thing is gone is not seen", async () => {
  await click("#left .view-link", "Files");
  for (const name of ["report.txt", "invoices"]) await choose(CENTER, name, "Add to favorites");
  await has(`${FAVORITES} .row`, "invoices");
  const names = () => value(`[...document.querySelectorAll("${FAVORITES} .row .name")].map((one) => one.textContent).join()`);
  const isOrder = (wanted) => until(async () => await names() === wanted, async () => `${wanted}, and not ${await names()}`);
  await isOrder("report.txt,invoices");
  await carry(`${FAVORITES} .row`, "invoices", `${FAVORITES} .part-top`, "Favorites");
  await isOrder("invoices,report.txt");
  await browser.cdp("Page.reload");
  await has("#left .row", "sales");
  await has(`${FAVORITES} .row`, "report.txt");
  await isOrder("invoices,report.txt");
  await guri.call("DELETE /files/folders/:id", { id: Number(kept()[0].split(" ").at(-1)) }, { person: "emilia" });
  await isOrder("report.txt");
  expect(kept()).toHaveLength(2);
  expect(browser.errors).toEqual([]);
});

async function clear() { for (const favorite of kept()) await guri.call("PATCH /favorites", { favorite, out: true }, { person: "emilia" }); }

/** Where each one is in the window and in the terminal, and what is seen there when it opens. */
const OTHERS = [
  { name: "check the mail", link: "Routines", sees: "Last runs" },
  { name: "report.txt", link: "Files", sees: "Saved in" },
  { name: "invoices", link: "Files", sees: "Nothing here yet." },
  { name: "#sales", sees: "sales" },
];
const isEmpty = (shown) => until(() => !kept().length, () => `${kept()} in:\n${shown()}`);

describe("in the window", () => {
  const { hear, nodes, press } = desktop;
  const isKept = (node) => (node.carries?.column ?? node.do?.[1])?.startsWith?.("favorite") ?? false;
  const nodeOf = (name, isFavorite) => until(() => nodes().find((node) => node.carries && node.label === name && isKept(node) === isFavorite), () => `${name} in:\n${desktop.shown()}`);
  /** As the program says it. */
  async function carry(name, isFavorite, placeOf) {
    const { carries, tells } = await nodeOf(name, isFavorite);
    await hear({ act: [...tells, "start"] });
    await hear({ act: await until(() => placeOf(carries), `where ${name} goes`) });
    await hear({ act: [...tells, "end"] });
  }
  const toFavorites = () => nodes().map(({ under }) => under?.takes).find((takes) => takes?.[0] === "land in favorites");
  async function choose(name, isFavorite, option) {
    await hear({ act: (await nodeOf(name, isFavorite)).alt, x: 300, y: 300 });
    await press(option);
  }

  beforeAll(async () => {
    await guri.call("POST /files/folders", { name: "invoices" }, { person: "emilia" });
    await desktop.open();
    await desktop.login();
  });
  beforeEach(clear);

  test.each(OTHERS)("$name goes to Favorites with the mouse and with its menu, opens from there and goes out", async ({ name, link, sees }) => {
    const ways = [[() => carry(name, false, toFavorites), () => carry(name, true, () => ["take out"])], [() => choose(name, false, "Add to favorites"), () => choose(name, true, "Remove from favorites")]];
    for (const [add, takeOut] of ways) {
      if (link) await press(link);
      await add();
      await until(() => kept().length === 1, "it is kept");
      await press("Board");
      await hear({ act: (await nodeOf(name, true)).do });
      await desktop.sees(sees);
      await takeOut();
      await isEmpty(desktop.shown);
    }
  });

  test("a line that opens nothing is not carried", async () => {
    await press("Lines");
    await nodeOf("go to sales", false);
    expect(nodes().filter(({ label }) => label === "only a note").map(({ carries }) => carries)).toEqual([undefined]);
  });

  test("a row goes before the favorite where it is left, whatever that one is", async () => {
    await press("Files");
    await choose("report.txt", false, "Add to favorites");
    const file = kept()[0];
    const { takes } = await nodeOf("report.txt", true);
    await carry("invoices", false, (carries) => [...takes, carries, takes[4]]);
    await until(() => kept().length === 2, "both are kept");
    expect(kept()[1]).toBe(file);
    for (const name of ["invoices", "report.txt"]) await choose(name, true, "Remove from favorites");
    await isEmpty(desktop.shown);
  });
});

describe.skipIf(!findProgram())("in the program that draws the window", () => {
  const drawn = createDesktop(guri, undefined, ["1000", "700"]);
  const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
  const spots = async (name) => all((await drawn.ask({ tree: true })).tree).filter((node) => node.name === name).map(({ bounds: [x, y, w, h] }) => ({ x: x + w / 2, y: y + h / 2 }));
  const isStill = () => until(async () => !(await drawn.ask({ frames: 20 })).moves, "it is still");
  afterAll(() => {
    drawn.stop?.();
    drawn.close();
  });

  beforeEach(clear);

  test("a file of the center is carried to Favorites", async () => {
    await drawn.open();
    await drawn.login();
    await drawn.press("Files");
    await drawn.sees("report.txt");
    await isStill();
    const { x, y } = (await spots("report.txt")).at(-1);
    await drawn.ask({ do: "down", x, y });
    await drawn.ask({ do: "move", x, y: y - 12 });
    await until(async () => (await spots("Leave it here")).length, "Favorites comes");
    await isStill();
    const [there] = await spots("Leave it here");
    await drawn.ask({ do: "move", ...there });
    await drawn.ask({ do: "up", ...there });
    await until(() => kept().length === 1, "it is kept");
  });
});

describe("in the terminal", () => {
  /** Where a text is, from a column of the screen on. */
  const spot = (words, from = 0) => {
    const rows = terminal.seen().split("\n");
    const y = rows.findIndex((row) => row.indexOf(words, from) >= 0);
    return y < 0 ? undefined : `${rows[y].indexOf(words, from) + 2};${y + 1}`;
  };
  const sees = (...what) => until(() => spot(...what), terminal.seen);
  const wide = () => terminal.seen().split("\n").find((row) => row.includes("│")).indexOf("│");
  /** Where a row of the left sidebar is, below another one. */
  const below = (above, name) => until(() => {
    const rows = terminal.seen().split("\n").map((row) => row.slice(0, row.indexOf("│")));
    const from = rows.findIndex((row) => row.includes(above));
    const y = rows.findIndex((row, i) => from >= 0 && i > from && row.includes(name));
    return y < 0 ? undefined : `${rows[y].indexOf(name) + 2};${y + 1}`;
  }, terminal.seen);
  const press = (button, at, end = "M") => terminal.press(`\x1b[<${button};${at}${end}`);
  const click = async (at, button = 0) => { for (const end of ["M", "m"]) await press(button, at, end); };
  /** Favorites comes only when something is carried. */
  async function carry(from, to) {
    const [x, y] = from.split(";").map(Number);
    await press(0, from);
    await press(32, `${x};${y + 1}`);
    const there = await sees(to);
    await press(32, there);
    await press(0, there, "m");
  }
  async function choose(at, option) {
    await click(at, 2);
    await click(await sees(option));
  }

  beforeAll(async () => {
    const home = newFolder(); // its downloads are not the ones of who runs this
    mkdirSync(join(home, "Downloads"));
    const { HOME } = process.env;
    process.env.HOME = home;
    try { await terminal.open(); } finally { process.env.HOME = HOME; }
  });
  beforeEach(clear);

  test.each(OTHERS)("$name goes to Favorites with the mouse and with its menu, opens from there and goes out", async ({ name, link, sees: opened }) => {
    const own = async () => {
      if (!link) return below("Channels", name);
      await click(await below("guri", "Board")); // a click on the link that is open closes its column
      await click(await below("guri", link));
      return sees(name, wide());
    };
    const favorite = () => below("Favorites", name);
    const ways = [
      [async () => carry(await own(), "Favorites"), async () => carry(await favorite(), "Direct messages")],
      [async () => choose(await own(), "Add to favorites"), async () => choose(await favorite(), "Remove from favorites")],
    ];
    for (const [add, takeOut] of ways) {
      await add();
      await until(() => kept().length === 1, terminal.seen);
      await click(await below("guri", "Board"));
      await click(await favorite());
      await sees(opened, wide());
      await takeOut();
      await isEmpty(terminal.seen);
    }
  });
});
