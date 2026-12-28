/** Choosing where what a person asks for runs, next to where they write, in the page, on a phone and in the terminal. What runs is in tests/unit/hosts.test.js. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readMachines } from "../../src/rows.js";
import { createBrowser } from "../browser.js";
import { addPlugin, chatWith, createData, createGateway, provider, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const dir = createData();
addPlugin(dir, "far", 'export const run = () => ({ output: "from far", errors: "", code: 0 }); export const place = () => ({ text: "far", commands: "far away" }); export const missing = () => globalThis.farGone ? "it is gone" : "";', {
  "host/far/missing": { function: "missing", help: "why far cannot be used", when: "far" },
  "host/far/run": { function: "run", title: "Far server", help: "run it far", when: "far" }, "host/far/place": { function: "place", help: "how far is", when: "far" },
  "host/shut/run": { function: "run", title: "Shut server", help: "without a key", when: "far", key: { name: "shut-key", title: "key of shut" } }, "host/shut/place": { function: "place", help: "where it is", when: "far" },
});
const guri = createGateway(dir);
const terminal = createTerminal(guri);
const browser = createBrowser(guri);
const { cdp, click, errors, has, login, open, opens, press, value, write } = browser;

function setFar(far) {
  guri.saveConfig(guri.config = { ...guri.config, plugins: { ...guri.config.plugins, far } });
  guri.readPaths();
  guri.onChange();
}
const last = () => guri.find("m.author = 'emilia' AND m.content ->> '$.text' IS NOT NULL").at(-1).content;
const wrote = (text, host) => until(() => last().text === text && last().host === host, () => `${text} in ${host}, and not ${JSON.stringify(last())}`);
async function shot(name) {
  if (!process.env.SHOTS) return;
  await browser.still();
  await Bun.write(`${process.env.SHOTS}/${name}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
}
const named = (name) => until(() => value(`document.querySelector("#where .host").getAttribute("aria-label").replace("Auto: ", "Runs in ") === "${name}"`), name);
const runsIn = (place) => named(`Runs in ${place}`);
const shotOfTerminal = async (name) => { if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/${name}.txt`, terminal.seen()); };

beforeAll(async () => {
  guri.create("sales", "emilia");
  for (const path of ["terminal", "sales"]) guri.attention.setLevel("guri", guri.channelId(path), "all"); // it works with everything there, so its computer is always seen
  await open();
  await login();
  await write("#terminal");
  await opens("#terminal");
}, 60_000);
afterAll(async () => {
  terminal.screen?.kill();
  await browser.close();
  guri.close();
});

test("with only one place there is nothing to choose, and with more it is next to where they write", async () => {
  const seen = () => value('document.querySelector("#where .host").checkVisibility()');
  expect(await seen()).toBe(false);
  await shot("web-one");
  setFar({});
  await runsIn("Far server");
  await shot("web-closed");
  expect(await value('[...document.querySelectorAll("#where .chooser")].map((one) => one.textContent.trim())')).toEqual(["terminal", "Auto: Far server"]);
  await click("#where .host");
  await has(".places .option", "Near computer");
  await has(".places .explains", "Auto runs in Far server now");
  await shot("web-open");
  await click(".places .option", "Near computer");
  await runsIn("Near computer");
  await until(() => value('document.activeElement.id === "field"'), "the keys are in the field");
  await write("one");
  await wrote("one", "near");
  await write("#sales");
  await opens("#sales");
  await runsIn("Far server"); // each channel has its own
  await write("#terminal");
  await opens("#terminal");
}, 30_000);

test("the keys choose it too", async () => {
  for (const type of ["rawKeyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key: "o", code: "KeyO", windowsVirtualKeyCode: 79, modifiers: 2 });
  await has(".menu .item", "Run it in");
  for (let i = 0; i < 9 && !await value('document.activeElement.matches(".item") && document.activeElement.textContent.includes("Run it in")'); i++) await press("ArrowDown");
  await press("ArrowRight");
  await has(".menu .item", "Auto");
  await until(() => value('document.activeElement.matches(".item") && document.activeElement.textContent.includes("Auto")'), "the first place");
  await press("ArrowDown");
  await press("Enter", "\r");
  await runsIn("Far server");
}, 30_000);

test("without choosing one it is sent also if the usual one cannot be used, because it can be for a person", async () => {
  const usual = (host) => { guri.saveConfig(guri.config = { ...guri.config, defaults: { ...guri.config.defaults, host } }); guri.onChange(); };
  usual("shut");
  await write("#sales");
  await opens("#sales");
  await named("Runs in Far server"); // the one of the settings cannot be used, so another one that a plugin adds
  await click("#where .host");
  await has(".places .explains", "Auto: Far server, as Shut server cannot be used now");
  await press("Escape");
  await write("good morning");
  await wrote("good morning", "far");
  usual("far");
}, 30_000);

test("a chat says where it runs", async () => {
  const end = Promise.withResolvers();
  provider.at = { "guri/emilia/prices": [end.promise] };
  provider.answers = [[chatWith({ goal: "the prices are in a list", text: "do it", name: "prices" })], "I will do it."];
  await write("@guri find the prices");
  await has("#thread .opened-go", "prices");
  await has("#right .row", "Thinking · Far server");
  await shot("web-chat-message");
  await click("#thread .opened-go");
  await until(() => value('document.body.innerText.includes("Goal: the prices are in a list · Runs in Far server")'), "it over the conversation");
  await shot("web-chat");
  end.resolve("done");
  await write("#terminal");
  await opens("#terminal");
  expect(errors).toEqual([]);
}, 30_000);

test("on the home it is chosen once there is a place, and it goes with what is written there", async () => {
  const isSeen = () => value('document.querySelector("#where .host").checkVisibility()');
  const picks = async (name, option = name) => {
    await click(".place");
    await click(".places .option", option);
    await until(() => value(`document.querySelector(".place").textContent === "${name}"`), "the place is chosen");
  };
  await click("#left .start");
  await has("#chat.home #box");
  expect(await isSeen()).toBe(false);
  const [height, corner] = await value('(box => [box.getBoundingClientRect().height, getComputedStyle(box).borderTopLeftRadius === getComputedStyle(box).borderTopRightRadius])(document.querySelector("#box"))');
  expect([height > 80, corner]).toEqual([true, true]);
  await picks("sales");
  await click("#where .host");
  await click(".places .option", "Near computer");
  await runsIn("Near computer");
  await write("from the home");
  await wrote("from the home", "near");
  await opens("#sales");
  await runsIn("Near computer");
  guri.join("@ana", "emilia");
  await click("#left .start");
  await has("#chat.home #box");
  await picks("ana", "@Ana");
  expect(await isSeen()).toBe(false); // nothing runs where no agent is
  await write("#terminal");
  await opens("#terminal");
}, 30_000);

test("on a phone", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await runsIn("Far server");
  expect(await value('document.querySelector("#where .host").getBoundingClientRect().height')).toBeGreaterThanOrEqual(40);
  await shot("phone-closed");
  await click("#where .host");
  await has(".places .option", "Far server");
  await has(".places .option", "Auto");
  expect(await value('document.querySelector(".places").textContent.includes("Shut server")')).toBe(false);
  await shot("phone-open");
  await click(".places .option", "Near computer");
  await runsIn("Near computer");
  expect(await value("document.documentElement.scrollWidth")).toBe(390);
}, 30_000);

test("the terminal has it over where they write, for the mouse and for the keys", async () => {
  const { click: clickOn, press: type, sees, seen } = terminal;
  await terminal.open();
  await type("from the start\r"); // with no conversation open it asks where it goes
  await sees("A channel is missing");
  await type("sales");
  await Bun.sleep(200);
  await type("\r");
  await sees("Auto: Far server ▾");
  await clickOn("Auto: Far server ▾");
  await sees("Auto runs in Far server now");
  await clickOn("Auto: Far server ▴");
  await Bun.sleep(200);
  expect(seen()).toContain("Auto runs in Far server now"); // a click in its field does not close it
  await clickOn("Near computer");
  await sees("Near computer ▾");
  await type("\r");
  await wrote("from the start", "near");
  await type("@guri/later\r"); // a new chat, with its goal, runs in the place that is seen
  await sees("The goal of guri/later");
  await type("it is done\r");
  await wrote("it is done", "near");
  await type("#terminal\r");
  await until(() => /#terminal ▾ .*(Auto: )?Far server ▾/.test(seen()), "both choosers, one beside the other");
  await shotOfTerminal("terminal-closed");
  await clickOn(/(Auto: )?Far server ▾/.exec(seen())[0]);
  await sees("Near computer");
  expect(seen()).toMatch(/╭─+╮[^]*Near computer[^]*╰─+╯.*\n.*#terminal ▾ .*(Auto: )?Far server ▴/); // its name is written where it is
  await shotOfTerminal("terminal-open");
  await clickOn("Near computer");
  await sees("Near computer ▾");
  await type("two\r");
  await wrote("two", "near");
  await type("\x0f");
  await sees("Run it in");
  await shotOfTerminal("terminal-keys");
  await type("\x1b");
  setFar(undefined);
  await until(() => !/(server|computer|Auto) ▾/.test(seen()), "nothing to choose");
}, 60_000);

test("a chosen place that cannot be used any more sends in Auto, and says so", async () => {
  await cdp("Emulation.clearDeviceMetricsOverride"); // on a phone Enter writes a line
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  setFar({});
  await click("#where .host");
  await click(".places .option ~ .option", "Far server"); // and not Auto, which names it too
  await runsIn("Far server");
  globalThis.farGone = true;
  guri.keys["shut-key"] = "a key"; // Auto then has another place to take
  await readMachines(guri);
  await named("Far server cannot be used now");
  await write("three");
  await has("body", "Far server cannot be used now, so this is Auto again. Send it again");
  expect(await value('document.querySelector("#field").value')).toBe("three"); // kept, and nothing ran
  expect(last().text).not.toBe("three");
  await press("Enter", "\r");
  await wrote("three", "near"); // the other one needs a key
  await terminal.click("Near computer ▾");
  await terminal.sees("Auto: Near computer");
  for (let i = 0; i < 2; i++) await terminal.press("\x1b[A"); // to Auto, which is the first one
  await terminal.press("\r");
  await terminal.sees("Auto: Near computer ▾");
  const { run, ...near } = guri.paths.get("host/near/run");
  guri.paths.delete("host/near/run");
  guri.onChange();
  await until(() => value('document.querySelector("#where .host").textContent === "Auto: Shut server"'), "the one that costs is named");
  await terminal.sees("Auto: Shut server ▾");
  guri.paths.set("host/near/run", { ...near, run });
  guri.onChange();
  globalThis.farGone = false;
  delete guri.keys["shut-key"];
  await readMachines(guri);
}, 60_000);

test("with no place where an agent can run each screen says so before they write, only when one is going to work, and opens Computers", async () => {
  const said = "No place to run · Open Computers";
  const isSaid = () => value(`(host => host.checkVisibility() && host.textContent === "${said}")(document.querySelector("#where .host"))`);
  const { far: _, ...only } = guri.config.plugins;
  guri.saveConfig(guri.config = { ...guri.config, plugins: only, defaults: { ...guri.config.defaults, host: undefined } });
  guri.readPaths();
  guri.paths.delete("host/near/run");
  guri.create("plans", "emilia");
  guri.attention.setLevel("guri", guri.channelId("plans"), "mentions");
  guri.onChange();
  await write("#terminal");
  await opens("#terminal");
  await until(isSaid, "it with nothing written");
  await shot("web-nowhere");
  await write("#plans");
  await opens("#plans");
  expect(await isSaid()).toBe(false);
  await write("#terminal");
  await opens("#terminal");

  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await until(isSaid, "it on a phone");
  await until(() => value('(text => text.clientWidth > 0 && text.scrollWidth <= text.clientWidth)(document.querySelector("#where .host > span"))'), "it is read whole");
  expect(await value("document.documentElement.scrollWidth")).toBe(390);
  await shot("phone-nowhere");
  await click("#where .host");
  await until(() => value('location.hash === "#/settings/machines"'), "Computers is open");

  const { click: clickOn, press: type, sees, seen } = terminal;
  await type("#plans\r");
  await until(() => /#plans ▾/.test(seen()) && !seen().includes("No place to run"), "nothing where no agent hears");
  await type("@guri run it");
  await sees(said);
  await shotOfTerminal("terminal-nowhere");
  await clickOn(said);
  await sees("how loaded their computers are");
}, 60_000);
