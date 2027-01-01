/** The settings in the browser, with the mouse, with the keys and in a narrow window. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createBrowser } from "../browser.js";
import { placeOf, shadeAt, stepIn } from "../../src/shades.js";
import { PASSWORD, addPlugin, createData, createGateway, until } from "../setup.js";

const dir = createData();
const pigeon = (name) => ({ function: name, help: "is for the tests", when: "pigeon" });
addPlugin(dir, "pigeon", "export const open = (_, { signal }) => new Promise((done) => signal.addEventListener('abort', done)); export const send = () => {}; export const lofts = () => ({ options: [{ name: 'fly', title: 'Fly', type: 'action', label: 'Fly', change: { path: 'GET /pigeon/lofts' } }, { name: 'loft', title: 'Loft', type: 'text', value: 'https://example.com/loft' }, { name: 'food', title: 'Food', type: 'text', value: 'javascript:alert(1)' }, { name: 'eggs', title: 'Eggs', type: 'list', items: [{ name: 'all', title: '2 eggs in the loft', help: 'they hatch when somebody has sat on them for long enough', options: [{ name: 'egg', title: 'Egg', type: 'text', value: 'warm' }] }] }] });", {
  about: { title: "Pigeon", help: "Letters by air" }, "bridge/pigeon/open": pigeon("open"), "bridge/pigeon/send": pigeon("send"), "GET /pigeon/lofts": { ...pigeon("lofts"), by: "owner", settings: "plugin" },
});
const guri = createGateway(dir);
const { cdp, click, close, errors, gone, has, login, mouse, open, press, still, value, write } = createBrowser(guri);
const config = () => JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
const type = (text) => cdp("Input.insertText", { text });
const size = (width) => cdp("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: false });
const focused = (text) => until(async () => (await value("[document.activeElement.textContent, document.activeElement.ariaLabel, document.activeElement.id].join()")).includes(text), `the keys are on ${text}`);
/** Opens a section with the mouse, from the settings. */
async function go(section) {
  await click("#page .open", section);
  await has("#page h1", section);
}

beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  guri.saveConfig(guri.config = { ...guri.config, plugins: { pigeon: {} } });
  guri.opened = guri.config;
  guri.readPaths();
  await open();
  await login();
  await size(1300);
}, 30_000);

afterAll(close);

test("a button beside the person opens the settings, and each section has its address", async () => {
  await click(".go-settings");
  await has("#page h1", "Profile");
  await has("#page .setting", "@Emilia");
  await gone("#chat");
  for (const name of ["Accounts", "Notifications", "Shortcuts", "Team", "Plugins", "Advanced"]) await go(name);
  expect(await value("location.hash")).toBe("#/settings/advanced");
  await go("Pigeon");
  await click("#page button.setting", "2 eggs in the loft");
  await has("#page .inside-item", "Egg");
  await click("#page button.setting", "2 eggs in the loft");
  await gone("#page .inside-item");
  await value('location.hash = "#/settings/nothing"');
  await has(".toast", "there are no settings called nothing");
  await click('#page [aria-label^="Back"]');
  await gone("#page");
  await focused("field");
});

test("a narrow window shows the list of the sections, and then one", async () => {
  await size(390);
  await value('location.hash = "#/settings"');
  await has(".sections");
  await gone("#page h1");
  for (const name of ["Profile", "Accounts", "Notifications", "Shortcuts", "Team", "Plugins", "Advanced"]) {
    await go(name);
    await gone(".sections");
    expect(await value("document.documentElement.scrollWidth <= innerWidth"), name).toBe(true);
    expect(await value('[...document.querySelectorAll("#page button:not(.switch, .dot-choice)")].filter((one) => one.checkVisibility()).every((one) => one.getBoundingClientRect().height >= 40)'), name).toBe(true);
    await click('#page [aria-label^="All the settings"]');
    await has(".sections");
  }
  await click('#page [aria-label^="Back"]');
  await gone("#page");
  await size(1300);
});

test("what is turned on or off says when it changes", async () => {
  await value('location.hash = "#/settings/plugins"');
  await click('#page [aria-label="Pigeon"]');
  await click(".dialog button", "Turn it off");
  await has("#page .setting", "not off yet");
  expect(config().plugins.pigeon).toEqual({ enabled: false });
  await click('#page [aria-label="Pigeon"]');
  await gone("#page .setting", "not off yet");
  expect(config().plugins.pigeon).toEqual({});
});

test("an address opens with a click, and nothing else is a link", async () => {
  await go("Pigeon");
  await has("#page .setting", "javascript:alert(1)");
  expect(await value('[...document.querySelectorAll("#page a")].map((one) => [one.href, one.target, one.rel].join(" ")).join()')).toBe("https://example.com/loft _blank noreferrer");
  await value('{ const all = [...document.querySelectorAll("#page a, #page button")]; all[all.findIndex((one) => one.matches("a")) - 1].focus(); }');
  await press("ArrowDown");
  await focused("example.com/loft");
});

test("one of several is chosen", async () => {
  await go("Profile");
  await click('#page .dot-choice[aria-label="Green"]');
  await until(() => guri.agent("emilia").color === "#2b7a3d");
  await has('#page .dot-choice[aria-label="Green"][aria-pressed="true"]');
});

test("an agent and a person have a view of their own under the team, with their picture", async () => {
  await go("Team");
  await has("#page button.setting", "ana");
  await click("#page button.setting", "guri");
  await has("#page h1", "guri");
  await has(".sections .current", "Team");
  expect(await value("location.hash")).toBe("#/settings/%40guri");
  await click("#page .choose", "medium");
  await click(".menu .item", "high");
  await until(() => config().agents?.guri.effort === "high");
  await has("#page .choose", "high");
  await value('new Promise((done) => Object.assign(document.createElement("canvas"), { width: 8, height: 8 }).toBlob((blob) => { const files = new DataTransfer(); files.items.add(new File([blob], "face.png", { type: "image/png" })); const input = document.querySelector("#page input[type=file]"); [...document.querySelectorAll("#page .setting button")].find((one) => one.textContent === "Change").click(); input.files = files.files; input.dispatchEvent(new Event("change")); done(); }))');
  await until(() => guri.agent("guri").picture);
  await click("#page .setting button", "Remove");
  await until(() => !guri.agent("guri").picture);
  await press("Escape");
  await has("#page h1", "Team");
  await click("#page button.setting", "emilia");
  await has("#page h1", "emilia");
  await click('#page [aria-label="Back to Team"]');
  await has("#page h1", "Team");
});

test("a text is written in its place, and what is wrong is said there", async () => {
  await go("Profile");
  await click("#page .setting button", "Edit");
  await type("I like short answers");
  await press("Escape");
  await gone("#page textarea");
  await has("#page h1", "Profile");
  await click("#page .setting button", "Edit");
  await type("I like short answers");
  await click("#page .writes button", "Save");
  await has("#page .written", "I like short answers");
  expect(guri.agent("emilia").profile).toBe("I like short answers");

  await go("Advanced");
  await click('#page input[aria-label="Longest command"]');
  await value('document.querySelector(\'#page input[aria-label="Longest command"]\').select()');
  await write("7");
  await until(() => config().defaults?.bash_seconds === 7);
  await gone("#page .line button");
});

test("a password has to be written twice, and what the gateway says does not close the dialog", async () => {
  await go("Profile");
  await click("#page section + section .setting button", "Change");
  const fill = async (...texts) => {
    for (const [i, text] of texts.entries()) {
      await value(`document.querySelectorAll(".dialog input")[${i}].select()`);
      await type(text);
    }
    await click(".dialog button", "Save");
  };
  await fill("not mine", "another one", "a different one");
  await has(".dialog .problem", "They are not the same");
  await fill("not mine", "another one", "another one");
  await until(async () => !["", "They are not the same"].includes(await value('document.querySelector(".dialog .problem").textContent')));
  await Bun.sleep(1_100); // what the gateway waits after a wrong one
  await fill(PASSWORD, "another one", "another one");
  await gone(".dialog");
  await has(".toast", "password");
  await focused("Change");
});

test("what is written while a form waits is not lost", async () => {
  const { verify } = guri.sessions;
  let answer;
  guri.sessions.verify = () => new Promise((_, fail) => { answer = () => fail(new Error("that is not it")); });
  try {
    await go("Profile");
    await click("#page section + section .setting button", "Change");
    for (const [i, text] of ["not mine", "a new password", "a new password"].entries()) {
      await value(`document.querySelectorAll(".dialog input")[${i}].focus()`);
      await type(text);
    }
    await click(".dialog button", "Save");
    await until(() => answer);
    await value('document.querySelectorAll(".dialog input")[2].focus()');
    await type(" and more");
    answer();
    await has(".dialog .problem", "that is not it");
    await type("!");
    expect(await value('[...document.querySelectorAll(".dialog input")].map((one) => one.value)')).toEqual(["not mine", "a new password", "a new password and more!"]);
    await click(".dialog button", "Cancel");
    await gone(".dialog");
  } finally {
    guri.sessions.verify = verify;
  }
});

test("another color is chosen in a surface, with the little animal in it, and saved once", async () => {
  await go("Profile");
  await has("#page .setting p", "Your little animal, and your name in a terminal");
  const chosen = () => value('document.querySelector(".shades").ariaValueText');
  await click("#page .setting button", "Another");
  await focused("Color");
  await still(); // it opens growing
  expect(await chosen()).toBe(shadeAt(placeOf("#2b7a3d")));
  const before = await value('getComputedStyle(document.querySelector(".shader .avatar")).backgroundImage');
  const { x, y, width, height } = await value('(({ x, y, width, height }) => ({ x, y, width, height }))(document.querySelector(".shades").getBoundingClientRect())');
  await mouse("mousePressed", { x: x + 5, y: y + height * 0.52 });
  await mouse("mouseMoved", { x: x + width * 0.75, y: y + height * 0.52 });
  await mouse("mouseMoved", { x: x + width + 20, y: y + height * 0.52 });
  expect(await value('document.querySelector(".shades").style.getPropertyValue("--across")')).toBe("1"); // both ends are the same red
  await mouse("mouseMoved", { x: x + width * 0.75, y: y + height * 0.52 });
  await mouse("mouseReleased", { x: x + width * 0.75, y: y + height * 0.52 });
  expect(await chosen()).toBe(shadeAt([0.75, 0.5]));
  expect(await value('getComputedStyle(document.querySelector(".shader .avatar")).backgroundImage')).not.toBe(before);
  await press("Escape");
  await gone(".shader");
  await has("#page h1", "Profile");
  expect(guri.agent("emilia").color).toBe("#2b7a3d"); // it stays as it was

  await click("#page .setting button", "Another");
  for (const key of ["ArrowRight", "ArrowUp", "Enter"]) await press(key);
  const next = shadeAt(stepIn(stepIn(placeOf("#2b7a3d"), "right"), "up"));
  await until(() => guri.agent("emilia").color === next);
  await gone(".shader");
  await focused("Another");
  await has(`#page .dot-choice[aria-label="${next}"][aria-pressed="true"]`);
  const paint = (color) => guri.call("PATCH /agents/:name", { name: "emilia", color }, { person: "emilia" }); // from another screen
  await paint("#2b7a3d"); // the one of its own goes away
  await has('#page .dot-choice[aria-label="Green"][aria-pressed="true"]');
  await focused("Another");
  await paint(next);
  await has(`#page .dot-choice[aria-label="${next}"]`);
  await value(`document.querySelector('#page .dot-choice[aria-label="${next}"]').focus()`);
  await paint("#2b7a3d"); // and now it has the keys
  await has('#page .dot-choice[aria-label="Green"][aria-pressed="true"]');
  expect(await value('document.activeElement.matches("#page .dot-choice")')).toBe(true);
});

test("the colors are three, seen in the whole page before they are saved, and there when it opens again", async () => {
  const page = () => value('getComputedStyle(document.querySelector("#page .page")).backgroundColor');
  const mine = () => guri.config.colors?.emilia;
  await go("Colors");
  const [brown, ink] = [await page(), { start: "#4a659c", end: "#25758b", accent: "#f2ab3f" }];
  await click("#page .look-choice", "Ink");
  await until(() => mine()?.end === ink.end);
  expect(mine()).toEqual(ink);
  await has('#page .look-choice[aria-pressed="true"]', "Ink");
  const blue = await page();
  expect(blue).not.toBe(brown);
  expect(await value('[...document.querySelectorAll(".look-own button")].map((one) => one.textContent)')).toEqual(["Gradient, start", "Gradient, end", "Accent"]);

  await click("#page .look-own button", "Gradient, end");
  await focused("Color");
  for (let i = 0; i < 9; i++) await press("ArrowRight");
  expect(await page()).not.toBe(blue);
  expect(mine()).toEqual(ink);
  await press("Escape");
  await gone(".shader");
  await until(async () => await page() === blue, "it goes back");

  await click("#page .look-own button", "Accent");
  for (const key of ["ArrowDown", "Enter"]) await press(key);
  const accent = shadeAt(stepIn(placeOf(ink.accent), "down"));
  await until(() => mine().accent === accent);
  await has("#page .look-own.chosen");
  await cdp("Page.reload");
  await has("#page .look-own.chosen");
  expect([mine(), await page()]).toEqual([{ ...ink, accent }, blue]);
  await click("#page .look-choice", "Brown");
  await until(async () => await page() === brown, "the usual ones again");
});

test("a gear opens the view of a plugin, which is in the menu while it is on", async () => {
  await go("Plugins");
  expect(await value('[...document.querySelectorAll("#page .setting .control")].every((one) => one.querySelector(".switch"))')).toBe(true); // nothing is below the list
  await click('#page [aria-label="Options of Pigeon"]');
  await has("#page h1", "Pigeon");
  await has("#page .setting", "Loft");
  expect(await value("[location.hash, document.querySelector('.sections .current').textContent].join()")).toBe("#/settings/plugins%2Fpigeon,Pigeon");
  await click('#page [aria-label="Back to Plugins"]');
  await has("#page h1", "Plugins");
  await click("#page .open", "Wiki");
  await has("#page h1", "Wiki");
  expect(await value('document.querySelector("#page [aria-label=\'Back to Plugins\']")?.checkVisibility() ?? false')).toBe(false); // it came from the menu
  await go("Plugins");
  await click('#page .switch[aria-label="Wiki"]');
  await click(".dialog button", "Turn it off").catch(() => {});
  await gone('#page [aria-label="Options of Wiki"]');
  expect(await value('document.querySelector(".sections").textContent')).not.toContain("Wiki");
  expect(await value('document.querySelector(".sections").textContent')).not.toContain("Sentry"); // it is off, and has options
  await click('#page [aria-label="Options of Sentry"]');
  await has("#page h1", "Sentry");
  await go("Plugins");
  await click('#page .switch[aria-label="Wiki"]');
  await has('#page [aria-label="Options of Wiki"]');
});

test("an invitation stays until it is closed", async () => {
  await go("Team");
  await click("#page .setting button", "Invite");
  await type("bea");
  await has(".dialog", "Invite only who you trust");
  await value('(() => { const select = document.querySelector(".dialog select"); select.selectedIndex = 2; select.dispatchEvent(new Event("change", { bubbles: true })); })()');
  await has(".dialog", "Only talks in the channels where you add them");
  expect(await value('document.querySelector(".dialog").textContent.includes("Invite only who you trust")')).toBe(false);
  await click(".dialog button", "Invite");
  await has(".dialog code a[target=_blank]", "#invite=");
  await has(".dialog .said-whole", "For bea, as guest, once and for a day. They will");
  await click(".dialog button", "Done");
  await gone(".dialog");
  await has("#page .setting", "bea");
  await click("#page button.setting", "ana");
  await click("#page .setting button", "Remove");
  await focused("Cancel");
  await click(".dialog button", "Remove");
  await until(() => !guri.agent("ana")?.password);
});

test("a shortcut is pressed to change it, and what is wrong with it is said there", async () => {
  const [main, option] = process.platform === "darwin" ? [4, "⌥G"] : [2, "Alt+G"];
  const hold = (key, code, modifiers) => cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code, modifiers });
  const mine = () => config().shortcuts?.people.emilia;
  await go("Shortcuts");
  await click("#page .setting .control button", "K");
  await has("#page .waits", "Press the keys");
  await hold("b", "KeyB", main);
  await has("#page .problem", "already");
  await hold("©", "KeyG", 1); // what a Mac writes with Option
  await until(() => mine()?.search === "alt+g");
  await gone("#page .waits");
  await click("#page .control button", option);
  await press("Escape");
  await gone("#page .waits");
  expect(mine()).toEqual({ search: "alt+g" });
  await click("#page .control button", option);
  await press("Backspace");
  await until(() => !mine());
});

test("the open sessions have a view of their own, and Escape goes back to the profile", async () => {
  await go("Profile");
  await click("#page .setting button", "See all");
  await has("#page h1", "Open sessions");
  await has(".sections .current", "Profile");
  await has("#page .setting", "this one");
  await click('#page [aria-label="Back to Profile"]');
  await has("#page h1", "Profile");
  await click("#page .setting button", "See all");
  await has("#page h1", "Open sessions");
  await press("Escape");
  await has("#page h1", "Profile");
});

test("the way to link a service is a button, and each half of a pair of shortcuts changes alone", async () => {
  await go("Notifications");
  await click("#page .setting button", "Link a service");
  await has("#page h1", "Accounts");
  await go("Shortcuts");
  await click("#page .setting button", process.platform === "darwin" ? "⌥↓" : "Alt+↓");
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "y", code: "KeyY", modifiers: 1 });
  await until(() => config().shortcuts?.people.emilia?.below === "alt+y");
  await gone("#page .waits");
  await click("#page .setting button", process.platform === "darwin" ? "⌥Y" : "Alt+Y");
  await press("Backspace");
  await until(() => !config().shortcuts);
});

test("a view opens from its top, also when the one before was scrolled", async () => {
  await size(390);
  await value('location.hash = "#/settings/profile"');
  await click("#page .setting button", "See all");
  await has("#page h1", "Open sessions");
  expect(await value('document.querySelector("#page .page").scrollTop')).toBe(0);
  expect(await value('document.querySelector("#page .page > .top").offsetHeight')).toBe(52);
  await size(1300);
});

test("on a phone a long value of a row leaves room for its name", async () => {
  await size(390);
  await value('location.hash = "#/settings/plugins%2Fpigeon"');
  await has("#page button.setting", "2 eggs in the loft");
  const [name, said, row] = await value('(() => { const row = [...document.querySelectorAll("#page button.setting")].find((one) => one.textContent.includes("eggs")); return [row.querySelector("div"), row.querySelector(".value"), row].map((one) => { const box = one.getBoundingClientRect(); return { left: box.left, right: box.right, cut: one.scrollWidth > one.clientWidth }; }); })()');
  expect(name.cut).toBe(false);
  expect(name.right).toBeLessThanOrEqual(said.left);
  expect(said.right).toBeLessThanOrEqual(row.right);
  await size(1300);
});

test("everything can be done with the keys", async () => {
  await press("Escape");
  await has("#page h1", "Plugins");
  await press("Escape");
  await gone("#page");
  await focused("field");
  await value('location.hash = "#/settings"');
  await focused("Profile");
  for (const name of ["Accounts", "Notifications", "Shortcuts", "Colors", "Sidebars", "Computers", "Team"]) {
    await press("ArrowDown");
    await has("#page h1", name);
  }
  await press("ArrowRight");
  await focused("guri");
  await press("Enter", "\r");
  await has("#page h1", "guri");
  await press("Escape");
  await has("#page h1", "Team");
  await focused("Team");
  await press("Escape");
  await gone("#page");
});

test("/settings opens them, and Ctrl+T without losing what was being written", async () => {
  await write("/settings plugins");
  await has("#page h1", "Plugins");
  await press("Escape");
  await focused("field");
  await type("half a message");
  for (const type of ["rawKeyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key: "t", code: "KeyT", windowsVirtualKeyCode: 84, modifiers: 2 });
  await has("#page h1", "Profile");
  await press("Escape");
  await gone("#page");
  expect(await value('document.getElementById("field").value')).toBe("half a message");
  expect(errors).toEqual([]);
});

test("logging out from the settings goes back to the door", async () => {
  await value('location.hash = "#/settings/profile"');
  await click("#page .setting:last-child button", "Log out");
  await click(".dialog button", "Log out");
  await has("#door");
  await gone("#page");
  await gone(".dialog");
});
