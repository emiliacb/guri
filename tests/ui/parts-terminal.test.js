/** The parts of the sidebars in the terminal, which go where the person takes them, with the mouse and with the keys. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createGateway, putFavorite, until } from "../setup.js";
import { DOWN, ESCAPE, LEFT, RIGHT, UP, createTerminal } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
const { chooses, click, press, seen, sees } = terminal;
const UNDO = "\x1a";
const COUNT = 8;

setDefaultTimeout(20_000);
beforeAll(async () => {
  for (const name of ["sales", ...Array.from({ length: COUNT }, (_, i) => `other${i}`)]) guri.create(name, "emilia");
  putFavorite(guri, guri.enter("@guri", "emilia"));
  await terminal.open();
  terminal.rows.clear();
  terminal.screen.terminal.resize(160, 40);
  await sees("All  guri");
});
afterAll(() => terminal.screen.kill());

const places = () => guri.config.sidebars?.emilia?.places;
const sideOf = (id) => ["left", "right", "hidden"].find((side) => places()?.[side].flat().includes(id));
const together = () => places().left.concat(places().right).filter((ids) => ids.length > 1).map((ids) => ids.join("+")).join();

/** Where a title is, as the terminal counts. */
function spotOf(title, across = 1) {
  const rows = seen().split("\n");
  const row = rows.findIndex((one) => new RegExp(`(^|│) (\\S )?${title}\\b`).test(one));
  return { x: rows[row].indexOf(` ${title}`) + 1 + across, y: row + 1 };
}
const mouse = (button, { x, y }, end = "M") => press(`\x1b[<${button};${x};${y}${end}`);
/** Takes a title to a place, and says what the line below says there. */
async function take(title, to, says) {
  await mouse(0, spotOf(title));
  await mouse(32, to);
  await sees(says);
}
async function drag(title, to, says) {
  await take(title, to, says);
  await mouse(0, to, "m");
}

test("a title goes to the other sidebar with the mouse, and Ctrl+Z takes it back from the text", async () => {
  await press("a draft");
  await drag("Favorites", { x: 150, y: 35 }, "Favorites: at the end of the right sidebar · Escape cancels");
  await sees("Ctrl+Z undoes it");
  expect(sideOf("favorites")).toBe("right");
  await press(UNDO);
  await until(() => sideOf("favorites") !== "right");
  await until(() => !seen().includes("Ctrl+Z undoes it"));
  await sees("a draft");
  await press("\x15");
});

test("a link that is left over the first list is a list, and one that is left over all is a link", async () => {
  const { y } = spotOf("Favorites");
  await drag("Files", { x: 5, y: y - 1 }, "Files: above Favorites in the left sidebar");
  await until(() => places().links.join() === "GET /board,GET /wiki,GET /routines");
  await drag("Favorites", { x: 5, y: 1 }, "Favorites: above Board in the left sidebar");
  await until(() => places().links[0] === "favorites");
  expect(places().links.length).toBe(4);
  await guri.call("PUT /sidebars", {}, { person: "emilia" });
  await until(() => spotOf("Board").y < spotOf("Files").y && spotOf("Files").y < spotOf("Favorites").y - 1);
});

/** The row of the divider, as the terminal counts, or 0 without one. */
const divider = () => seen().split("\n").findIndex((row) => /^[▔▁]{9}/.test(row)) + 1;

test("a divider is between the links and the lists while a part is carried, also without any of them, and what goes over it changes", async () => {
  const links = () => places()?.links.join();
  expect(divider()).toBe(0);
  await take("Files", { x: 5, y: spotOf("Favorites").y }, "Files:");
  const y = divider();
  expect([y - spotOf("Files").y, spotOf("Favorites").y - y]).toEqual([1, 1]);
  await mouse(32, { x: 5, y });
  await sees("Files: above Favorites");
  await mouse(0, { x: 5, y }, "m");
  await until(() => links() === "GET /board,GET /wiki,GET /routines", links);
  await until(() => divider() === 0);
  await take("Files", { x: 5, y: spotOf("Routines").y }, "Files: above Routines");
  expect(divider()).toBe(spotOf("Routines").y + 1);
  await mouse(0, { x: 5, y: divider() - 1 }, "m");
  await until(() => links() === "GET /board,GET /wiki,GET /files,GET /routines", links);
  for (const one of ["board", "wiki", "routines", "files"]) await guri.call("PATCH /sidebars", { part: `GET /${one}`, side: "hidden" }, { person: "emilia" });
  await until(() => !/^ . (Board|Wiki|Routines|Files)/m.test(seen()), seen);
  const over = { x: 5, y: spotOf("Favorites").y - 1 };
  await take("Direct messages", over, "Direct messages: the last link of the left sidebar");
  expect(divider()).toBe(over.y);
  await mouse(0, over, "m");
  await until(() => links() === "direct", links);
  for (const part of ["favorites", "channels"]) await guri.call("PATCH /sidebars", { part, side: "hidden" }, { person: "emilia" });
  await until(() => !/^ (Favorites|Channels)/m.test(seen()), seen);
  const under = { x: 5, y: spotOf("Direct messages").y + 1 };
  await take("Direct messages", under, "Direct messages: in the left sidebar");
  expect(divider()).toBe(under.y);
  await mouse(0, under, "m");
  await until(() => links() === "", links);
  await guri.call("PUT /sidebars", {}, { person: "emilia" });
  await until(() => /^ . Board[^]*^ Direct messages/m.test(seen()), seen);
});

test("in a narrow terminal the way to take it back fits whole", async () => {
  await drag("Favorites", { x: 150, y: 35 }, "Favorites: at the end of the right sidebar");
  terminal.screen.terminal.resize(60, 20);
  await until(() => seen().split("\n").some((row) => row.includes("Ctrl+Z undoes it") && Bun.stringWidth(row) <= 60));
  await press(UNDO);
  terminal.screen.terminal.resize(160, 40);
  await until(() => !seen().includes("Ctrl+Z undoes it"));
  expect(sideOf("favorites")).not.toBe("right");
});

test("on the words of another title it is its tab, after them it goes over it, and a click puts one in front", async () => {
  await drag("Direct messages", spotOf("Channels"), "Direct messages: together with Channels");
  await until(() => together() === "channels+direct");
  await click("›"); // the two do not fit
  await until(() => places().on.includes("direct"));
  await sees(" guri ");
  await drag("Routines", spotOf("Board", 15), "Routines: above Board in the left sidebar");
  await until(() => places().left[0][0] === "GET /routines");
  await click("Ctrl+Z undoes it");
  await until(() => places().left[0][0] === "GET /board");
  await drag("Routines", spotOf("Board"), "Routines: above Board in the left sidebar"); // a view is never a tab
  await until(() => places().left[0][0] === "GET /routines");
  await press(UNDO);
  await until(() => together() === "channels+direct");
});

test("what was done is not offered back when another screen took the part to another side", async () => {
  await drag("Favorites", { x: 150, y: 35 }, "Favorites: at the end of the right sidebar");
  await sees("Ctrl+Z undoes it");
  await guri.call("PATCH /sidebars", { part: "favorites", side: "left", before: "channels" }, { person: "emilia" });
  await until(() => !seen().includes("Ctrl+Z undoes it"));
  await press(UNDO);
  await Bun.sleep(100);
  expect(sideOf("favorites")).toBe("left");
});

test("Escape in the middle of a drag cancels it, whatever the mouse does until it is let go", async () => {
  const before = JSON.stringify(places());
  const there = { x: 150, y: 35 };
  await take("Favorites", there, "Favorites: at the end of the right sidebar");
  await press(ESCAPE);
  await until(() => !seen().includes("Escape cancels"));
  await mouse(32, { ...there, y: 30 });
  await mouse(0, there, "m");
  await drag("Favorites", { x: 80, y: 20 }, "Favorites: it stays where it is"); // out of the sidebars
  await Bun.sleep(100);
  expect(JSON.stringify(places())).toBe(before);
});

test("the end of a part leaves fewer rows of it, and there is a way to see the rest", async () => {
  const channels = () => terminal.listed().filter((row) => /^#/.test(row)).length;
  await click("‹");
  await until(() => channels() > COUNT);
  const last = seen().split("\n").findLastIndex((row) => row.startsWith(" #")) + 1;
  await mouse(0, { x: 5, y: last + 1 });
  await mouse(32, { x: 5, y: last - 5 });
  await until(() => channels() < COUNT);
  await mouse(0, { x: 5, y: last - 5 }, "m");
  await until(() => places().rows.channels);
  const { channels: most } = places().rows;
  expect(channels()).toBe(most);
  await click("more");
  await until(() => channels() > COUNT);
  await click("fewer");
  await until(() => channels() === most);
  await press(LEFT);
  await until(async () => { await press(DOWN); return terminal.chosen().includes(`#terminal`); }); // the last one
  expect(channels()).toBe(most);
  await press(ESCAPE);
});

test("+ and - on a title show more or fewer rows, from two of them to all", async () => {
  const channels = () => terminal.listed().filter((row) => /^#/.test(row)).length;
  const { channels: most } = places().rows;
  await press(LEFT);
  await until(async () => { if (terminal.chosen().includes("Channels")) return true; await press(UP); return false; });
  await sees("+ - more or fewer rows");
  await press("--");
  await until(() => channels() === most - 2 && places().rows.channels === most - 2);
  await press("-".repeat(COUNT));
  await until(() => channels() === 2 && places().rows.channels === 2);
  await press("+".repeat(COUNT * 2));
  await until(() => channels() > COUNT && places().rows.channels === undefined);
  await press(ESCAPE);
});

test("the keys take a part to the other side, and Escape leaves it where it was", async () => {
  expect(seen()).not.toContain("Activity"); // alone in its sidebar
  await drag("Favorites", { x: 150, y: 35 }, "Favorites: at the end of the right sidebar");
  await sees("Activity");
  await press(RIGHT);
  await chooses("Activity");
  await press("m");
  await sees("Activity is taken · Enter leaves it · Escape cancels");
  await sees("Activity ↕");
  await press(LEFT);
  await sees("Activity: above Board in the left sidebar");
  await press(ESCAPE);
  await sees("Activity: Cancelled");
  expect(sideOf("agents")).toBe("right");
  await press(ESCAPE);
  await drag("Favorites", { x: 5, y: 35 }, "Favorites: at the end of the left sidebar");
  await until(() => sideOf("favorites") === "left");
  await press(RIGHT);
  await until(() => terminal.chosen().includes("All")); // the first line of a part without a title has its menu
  await press("\x0f");
  await click("Hide");
  await until(() => sideOf("agents") === "hidden");
  await sees("Activity: hidden  Ctrl+Z undoes it");
});

test("a sidebar without anything leaves its place, and the keys and its button open what can go there", async () => {
  expect(seen()).not.toContain("Activity │");
  await press(ESCAPE, RIGHT);
  await chooses("Show Activity");
  await press(ESCAPE);
  await until(() => !seen().includes("Show Activity"));
  await click("◨");
  await sees("Nothing here");
  await press("\r");
  await until(() => sideOf("agents") === "right");
  await chooses("All");
  await press(ESCAPE);
});

test("on a narrow terminal the line below is whole while a part is taken", async () => {
  terminal.rows.clear();
  terminal.screen.terminal.resize(84, 40);
  await sees("◧");
  await press(LEFT);
  await until(async () => { if (terminal.chosen().includes("Favorites")) return true; await press(UP); return false; });
  await press(" ", RIGHT);
  await until(() => /^Favorites: above Activity in the right sidebar · Enter leaves it/m.test(seen()), seen);
  await press("\r");
  await until(() => /^\+ {2}Favorites: above Activity in the right sidebar {2}Ctrl\+Z undoes it/m.test(seen()), seen);
  await press(ESCAPE);
});

test("a list among the links opens in the column, and where there is no room for it, before what is chosen", async () => {
  terminal.rows.clear();
  terminal.screen.terminal.resize(160, 40);
  await sees("#sales");
  await guri.call("PATCH /sidebars", { part: "channels", side: "left", before: null, link: true }, { person: "emilia" });
  await until(() => !seen().includes("#sales"));
  await click("Channels");
  await sees("Choose one at the left.");
  await press(DOWN, DOWN);
  await chooses("#other1");
  await press("\r");
  await sees("◧  ◫ #other1");
  expect(seen()).toContain("#sales");
  await click("◫");
  await until(() => !seen().includes("#sales"));
  const link = spotOf("Channels");
  await mouse(0, link);
  await mouse(0, link, "m");
  await until(() => seen().includes("#sales") && !seen().includes("Choose one")); // in the center
  await press(DOWN); // the keys show the column
  await sees("Choose one at the left.");
  await click("◫");
  await until(() => !seen().includes("Choose one"));
  await Bun.sleep(100);
  expect(seen()).not.toContain("Choose one");
  await click("◫");
  await sees("Choose one at the left.");
  await click("#other1");
  await sees("◧  ◫ #other1");
  terminal.rows.clear();
  terminal.screen.terminal.resize(60, 40);
  await sees(" ‹ #other1");
  expect(seen()).not.toContain("#sales");
  await click(" ‹ ");
  await click("#sales");
  await sees(" ‹ #sales");
  terminal.rows.clear();
});

test("the keys take a part between a closed one and the next one", async () => {
  terminal.screen.terminal.resize(160, 40);
  await guri.call("PUT /sidebars", {}, { person: "emilia" });
  for (const input of [{ part: "favorites", folded: true }, { part: "channels", side: "left", before: null }]) await guri.call("PATCH /sidebars", input, { person: "emilia" });
  await until(() => /^ Favorites .*▾[^]*^ Direct messages[^]*^ Channels/m.test(seen()), seen);
  await press(LEFT);
  await until(async () => { if (terminal.chosen().includes("Channels")) return true; await press(DOWN); return false; });
  await press("m");
  await sees("Channels is taken");
  await until(async () => { if (seen().includes("Channels: above Direct messages in the left sidebar")) return true; await press(UP); return false; });
  await press("\r");
  await until(() => places().left.flat().slice(-3).join() === "favorites,channels,direct");
  await press(ESCAPE, UNDO);
  await until(() => places().left.flat().at(-1) === "channels");
});

test("a view that is left on Favorites is a favorite, Escape there leaves all as it was, and its part does not move", async () => {
  terminal.screen.terminal.resize(160, 40);
  await guri.call("PUT /sidebars", {}, { person: "emilia" });
  await until(() => /^ . Board[^]*^ . Routines[^]*^ Favorites/m.test(seen()), seen);
  const favorites = () => guri.config.sidebars.emilia.favorites;
  const [routines, before, was] = [guri.create("routines", "emilia"), favorites(), JSON.stringify(places())];
  const there = spotOf("Favorites");
  await take("Routines", there, "Leave it to have it in your favorites · Escape cancels");
  await mouse(32, { x: 150, y: 35 });
  await sees("Routines: at the end of the right sidebar");
  await mouse(32, there);
  await sees("Leave it to have it in your favorites");
  await press(ESCAPE);
  await mouse(0, there, "m");
  await until(() => !seen().includes("Escape cancels"));
  expect(favorites()).toEqual(before);
  await drag("Routines", there, "Leave it to have it in your favorites");
  await until(() => favorites().length > before.length, seen);
  expect(favorites()).toEqual([...before, routines]);
  expect(JSON.stringify(places())).toBe(was);
  await press(UNDO);
  await until(() => favorites().length === before.length, seen);
});

test("a channel gets another name while the left sidebar has nothing", async () => {
  terminal.screen.terminal.resize(160, 40);
  await guri.call("PUT /sidebars", { places: { left: [], links: [], right: [["agents"]], hidden: [["GET /board"], ["GET /wiki"], ["GET /routines"], ["favorites"], ["channels"], ["direct"]] } }, { person: "emilia" });
  await press("#sales\r");
  await until(() => !/^ Channels/m.test(seen()));
  await press("\x0f");
  await click("Rename");
  await sees("Another name");
  await press("\x15shop\r");
  await until(() => guri.exists("shop"));
  await until(() => !/^ Channels/m.test(seen()));
});
