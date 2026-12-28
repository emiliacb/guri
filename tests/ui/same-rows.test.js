/** A row with others inside opens and folds the same in every list, whatever it is: a channel, a private conversation or a page. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, login, mouse, open, press, settled, still, value } = createBrowser(guri);
const person = { person: "emilia" };
const [LEFT, COLUMN, RIGHT] = ["#left", ".column", "#right"];
const put = (part, side, link) => guri.call("PATCH /sidebars", { part, side, before: link ? "GET /board" : null, link }, person);

beforeAll(async () => {
  for (const path of ["sales", "sales/north", "website"]) guri.create(path, "emilia");
  guri.channelId("guri/emilia/plan");
  for (const [name, inside] of [["Trips"], ["Lisbon", "wiki/Trips"], ["Rubric"]]) await guri.call("POST /wiki/pages", { name, inside }, person);
  for (const name of ["Notes", "Papers"]) await guri.call("POST /files/folders", { name }, person);
  const { rows } = await guri.call("GET /files/tree", {}, person);
  await guri.call("POST /files/folders", { name: "Bills", inside: rows.find(({ title }) => title === "Papers").id.replace("folder ", "") }, person);
  await open();
  await login();
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1700, height: 900, deviceScaleFactor: 1, mobile: false }); // with room for the second navigation beside the text
}, 30_000);
afterAll(close);

for (const [list, where, name, inside, other, setUp] of [
  ["Channels", LEFT, "sales", "north", "website"],
  ["Direct messages", LEFT, "guri", "plan", "ana"],
  ["Channels in the second navigation", COLUMN, "sales", "north", "website", async () => {
    await put("channels", "left", true);
    await click("#left .part-top", "Channels");
  }],
  ["the Wiki in the second navigation", COLUMN, "Trips", "Lisbon", "Rubric", () => click("#left .view-link", "Wiki")],
  ["the folders of Files in the second navigation", COLUMN, "Papers", "Bills", "Notes", () => click("#left .view-link", "Files")],
  ["the Wiki as a list at the left", LEFT, "Trips", "Lisbon", "Rubric", () => put("GET /wiki", "left")],
  ["the Wiki as a list at the right", RIGHT, "Trips", "Lisbon", "Rubric", () => put("GET /wiki", "right")],
]) test(`in ${list}, a click opens a row and what it has inside, and one more folds it, as its arrow and the keys do`, async () => {
  await setUp?.();
  const isSeen = (title, is) => until(async () => (await value(`[...document.querySelectorAll("${where} .row.nested .open .name")].some((one) => one.checkVisibility() && one.textContent === "${title}")`)) === is, () => `${title} is ${is ? "" : "not "}seen`);
  const isOpen = (title) => until(() => value(`document.querySelector("${where} .current .name")?.textContent === "${title}"`), `${title} is open`);
  const rowOf = (title) => `[...document.querySelectorAll("${where} .row")].find((one) => one.checkVisibility() && one.querySelector(".name")?.textContent === "${title}")`;
  const arrow = async () => {
    await still();
    await value(`${rowOf(name)}.querySelector("[aria-expanded]").click()`);
    await settled();
  };

  await click(`${where} .row .open`, other);
  await isOpen(other);
  await isSeen(inside, false);
  for (let i = 0; i < 2; i++) {
    await click(`${where} .row .open`, name);
    await isOpen(name);
    await isSeen(inside, true);
    await click(`${where} .row .open`, name);
    await isSeen(inside, false);
    await isOpen(name);
  }
  await arrow();
  await isSeen(inside, true);
  await arrow();
  await isSeen(inside, false);

  await arrow();
  await click(`${where} .row .open`, inside);
  await isOpen(inside);
  await click(`${where} .row .open`, name);
  await isOpen(name);
  await isSeen(inside, true);

  await press(where === RIGHT ? "ArrowRight" : "ArrowLeft"); // the keys go to the list, on the open row
  await until(() => value(`document.querySelector("${where} .chosen .name")?.textContent === "${name}"`), "the row has the keys");
  await press("ArrowLeft");
  await isSeen(inside, false);
  await press("ArrowRight");
  await isSeen(inside, true);
  await press("ArrowLeft");
  await isSeen(inside, false);
  await press("Escape");
  expect(errors).toEqual([]);
});

test("a page is carried to another place of its level, as a channel is", async () => {
  await put("GET /wiki", "left");
  const names = () => value('[...document.querySelectorAll("#left .row:not(.nested) .open .name")].map((one) => one.textContent).join()');
  const at = (title) => value(`(({ x, y, height }) => ({ x: x + 40, y: y + height / 2 }))([...document.querySelectorAll("#left .row")].find((one) => one.querySelector(".name")?.textContent === "${title}").getBoundingClientRect())`);
  await until(async () => (await names()).includes("Rubric,Trips"), names);
  await still();
  const from = await at("Trips");
  await mouse("mousePressed", from);
  await mouse("mouseMoved", { x: from.x, y: from.y - 8 });
  await Bun.sleep(100);
  await still();
  const to = await at("Rubric"); // Favorites came over them
  await mouse("mouseMoved", { x: to.x, y: to.y - 6 });
  await mouse("mouseReleased", { x: to.x, y: to.y - 6 });
  await until(async () => (await names()).includes("Trips,Rubric"), names);
});
