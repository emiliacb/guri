/** A shared file that goes to a folder in the view Files: with the mouse and a finger in the page, with the mouse in the window, and with the keys in the terminal. */
import { afterAll, beforeAll, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { at, openBoat, turnOn } from "../boat.js";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { serve } from "../../src/server.js";
import { newPort, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const boat = openBoat();
const guri = turnOn(boat);
guri.create("sales", "emilia");
guri.saveConfig(guri.config = { ...guri.config, server: { listen: `127.0.0.1:${newPort()}` } });
guri.close = serve(guri);
const browser = createBrowser(guri);
const { cdp, gone, has, mouse, press, still, value } = browser;
const desktop = createDesktop(guri);
const terminal = createTerminal(guri);
const who = { ...at(guri), host: "boat" };
const as = { person: "emilia" };
const rows = async () => (await guri.call("GET /files", {}, as)).rows;
const report = async () => (await rows()).flatMap(({ title, inside = [] }) => [{ title }, ...inside.map((one) => ({ ...one, title: `${title}/${one.title}` }))]).find(({ title }) => title.endsWith("report.txt"))?.title;
const isAt = (path) => until(async () => await report() === path, `it is ${path}`);

setDefaultTimeout(20_000);
beforeAll(async () => {
  await guri.call("bash/run", { command: "echo 'twelve sales' > report.txt" }, who);
  await guri.call("file/share", { path: "report.txt" }, who);
  for (const name of ["trips", "work"]) await guri.call("POST /files/folders", { name }, as);
  await browser.open();
  await browser.login();
  await browser.click(".view-link", "Files");
  await has("#center .thin", "report.txt");
});
beforeEach(async () => { // out of any folder, and seen there
  const all = (await rows()).flatMap((one) => [one, ...(one.inside ?? [])]);
  await guri.call("POST /files/:id/move", { id: all.find(({ title }) => title === "report.txt").id }, as);
  guri.onRefresh("GET /files");
  await until(async () => (await names()).at(-1) === "report.txt", "it is out in the page");
  await still();
});
afterAll(async () => {
  desktop.stop?.();
  terminal.screen?.kill();
  await browser.close();
  guri.close();
  boat.close();
});

const names = () => value('[...document.querySelectorAll("#center .thin b")].map((one) => one.textContent)');
const spotOf = (name) => value(`(({ x, y, height }) => ({ x: x + 90, y: y + height / 2 }))([...document.querySelectorAll("#center .thin")].find((one) => one.querySelector("b").textContent === "${name}").getBoundingClientRect())`);
const aimed = () => value('[...document.querySelectorAll("#center .aimed b")].map((one) => one.textContent).join()');
/** Takes the file with the mouse, and stays over something. */
async function carry(to) {
  const from = await spotOf("report.txt");
  await mouse("mousePressed", from);
  await mouse("mouseMoved", { ...from, y: from.y - 8 });
  await has(".fly", "report.txt");
  await mouse("mouseMoved", to);
}

test("in the page a folder says that it takes the file, and has it when it is left there", async () => {
  const trips = await spotOf("trips");
  await carry(trips);
  expect(await aimed()).toBe("trips");
  await mouse("mouseReleased", trips);
  await isAt("trips/report.txt");
  await gone(".fly");
  await gone("#center .thin", "report.txt");
  await has("#center .thin", "1 file");
  expect(await value('document.querySelectorAll(".menu .item").length + document.querySelectorAll("#center [aria-expanded=true]").length')).toBe(0); // it was no click
});

test("in the page Escape cancels, and where it was changes nothing", async () => {
  const [work, own] = [await spotOf("work"), await spotOf("report.txt")];
  await carry(work);
  expect(await aimed()).toBe("work");
  await press("Escape");
  await mouse("mouseReleased", work);
  await gone(".fly");
  await carry(own);
  expect(await aimed()).toBe("");
  await mouse("mouseReleased", own);
  await gone(".fly");
  expect([await report(), await names()]).toEqual(["report.txt", ["trips", "work", "report.txt"]]);
  await guri.call("POST /files/:id/move", { id: (await rows()).at(-1).id, folder: "work" }, as);
  guri.onRefresh("GET /files");
  await gone("#center .thin", "report.txt");
  await browser.click("#center .thin .open", "work");
  await has("#center .thin", "report.txt");
  await still();
  const inside = await spotOf("report.txt");
  await mouse("mousePressed", inside);
  await mouse("mouseMoved", { ...inside, y: inside.y - 8 });
  await has(".fly", "report.txt");
  expect(await aimed()).toBe(""); // no folder here takes it
  await mouse("mouseReleased", inside);
  expect(await report()).toBe("work/report.txt");
  await browser.click(".view-link", "Files");
  await gone("#center .thin", "report.txt");
});

test("in the page an error puts the file back and says why", async () => {
  const path = guri.paths.get("POST /files/:id/move");
  const { run } = path;
  path.run = () => { throw new Error("the folder is locked"); };
  const trips = await spotOf("trips");
  await carry(trips);
  await mouse("mouseReleased", trips);
  await until(() => value('document.body.innerText.includes("the folder is locked")'), "it says why");
  expect(await names()).toEqual(["trips", "work", "report.txt"]);
  path.run = run;
});

test("in the phone a finger that holds the file takes it, and its menu opens if it goes nowhere", async () => {
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 1, mobile: true });
  await still();
  const touch = (type, one) => cdp("Input.dispatchTouchEvent", { type, touchPoints: one ? [one] : [] });
  const [from, trips] = [await spotOf("report.txt"), await spotOf("trips")];
  await touch("touchStart", from);
  await has(".fly", "report.txt");
  await touch("touchEnd");
  await has(".sheet .item", "Move to a folder");
  await press("Escape");
  await gone(".sheet .item");
  await still();
  await touch("touchStart", from);
  await has(".fly", "report.txt");
  for (const part of [0.5, 1]) await touch("touchMove", { x: from.x, y: from.y + (trips.y - from.y) * part });
  await until(async () => await aimed() === "trips", "the folder says it");
  await touch("touchEnd");
  await isAt("trips/report.txt");
  await cdp("Emulation.clearDeviceMetricsOverride");
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  expect(browser.errors).toEqual([]);
});

test("in the window only the folders that take the file say so, and it goes where it is left", async () => {
  await desktop.open();
  await desktop.login();
  await desktop.press("Files");
  await desktop.sees("report.txt");
  const taking = () => desktop.nodes().filter(({ takes }) => takes?.[0] === "land into").map(({ label }) => label);
  const { carries, tells } = desktop.nodes().find((node) => node.carries && node.label === "report.txt");
  const says = (step) => desktop.hear({ act: [...tells, step] }); // as the program does
  expect(taking()).toEqual([]);
  await says("start");
  await until(() => taking().join() === "trips,work", () => taking().join());
  await says("end"); // Escape
  await until(() => !taking().length, "none takes it");
  expect(await report()).toBe("report.txt");
  await says("start");
  await until(() => taking().length, "they take it");
  await desktop.hear({ act: [...desktop.nodes().find(({ takes, label }) => takes?.[0] === "land into" && label === "work").takes, carries] });
  await says("end");
  await isAt("work/report.txt");
  await until(() => !desktop.nodes().some((node) => node.carries && node.label === "report.txt"), "it is in the closed folder");
});

test("in the terminal the keys take the file, choose the folder and leave it there", async () => {
  await terminal.open();
  await terminal.click("Files");
  await terminal.sees("report.txt");
  await terminal.press("\x1b[A", "\x1b[A"); // over the button of a new folder
  await terminal.chooses("report.txt");
  await terminal.sees("m takes it");
  await terminal.press("m", "\x1b[A");
  await terminal.sees("report.txt ↔");
  await terminal.chooses("work");
  await terminal.press("\x1b");
  await terminal.chooses("report.txt");
  expect(await report()).toBe("report.txt");
  await terminal.press("m", "\x1b[B", "\r");
  await isAt("trips/report.txt");
});

test("in the terminal the mouse takes the file to a folder, and leaves it where it was anywhere else", async () => {
  await terminal.sees("report.txt");
  await terminal.drag("report.txt", "takes it"); // the line of the keys, which takes nothing
  expect(await report()).toBe("report.txt");
  const marked = async () => {
    await terminal.sees("report.txt ↔");
    await terminal.chooses("work");
  };
  await terminal.drag("report.txt", "work", { after: "▪", held: marked }); // the one of the list, which is above the file
  await isAt("work/report.txt");
});

test("a folder that is not there anymore takes nothing, and is not made again", async () => {
  const [trips] = await rows();
  const file = (await rows()).at(-1).id;
  const drop = () => guri.call(trips.drop.path, { ...trips.drop.input, [trips.drop.as]: file }, as);
  const id = Number(trips.id.replace("folder ", ""));
  await guri.call("PATCH /files/folders/:id", { id, name: "travels" }, as);
  await drop(); // with the list from before
  expect((await rows()).map(({ title }) => title)).toEqual(["travels", "work"]);
  expect((await rows())[0].inside.map(({ title }) => title)).toEqual(["report.txt"]);
  await guri.call("POST /files/:id/move", { id: file }, as);
  await guri.call("DELETE /files/folders/:id", { id }, as);
  await expect(drop()).rejects.toThrow("there is no folder like that");
  expect((await rows()).map(({ title }) => title)).toEqual(["work", "report.txt"]);
  await guri.call("POST /files/folders", { name: "trips" }, as);
});

test("a folder inside another one takes the file too", async () => {
  await guri.call("POST /files/folders", { name: "lisbon", inside: Number((await rows())[0].id.replace("folder ", "")) }, as);
  const lisbon = (await rows())[0].inside.find(({ title }) => title === "lisbon");
  await guri.call(lisbon.drop.path, { ...lisbon.drop.input, [lisbon.drop.as]: (await rows()).at(-1).id }, as);
  expect((await rows())[0].inside[0].inside.map(({ title }) => title)).toEqual(["report.txt"]);
  expect((await rows()).map(({ title }) => title)).toEqual(["trips", "work"]);
});
