/** The sidebars of the page after they are used for a while: what is in one line, what is cut, and what the keys do on each row. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addChats, createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, has, login, mouse, open, press, settled, value, write } = createBrowser(guri);

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.editChannel(guri.create("sales", "emilia"), { favorite: true }, "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  addChats(guri, { "helper/emilia/report": { state: "working", agent: "helper", by: "emilia", on: null, since: Date.now() } });
  guri.channelId("helper/emilia/report");
  guri.join("helper/emilia/report", "emilia");
  for (let i = 0; i < 40; i++) guri.create(`team-${i}`, "emilia");
  await open();
  await login();
}, 30_000);
afterAll(close);

test("Ctrl+R on a favorite renames its channel", async () => {
  const id = guri.channelId("sales");
  await click("#left .row", "sales"); // the favorite is the first one
  await press("Escape");
  await press("ArrowLeft");
  for (const type of ["rawKeyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key: "r", code: "KeyR", windowsVirtualKeyCode: 82, modifiers: 2 });
  await settled();
  await until(() => value('document.activeElement.value === "sales"'), "the field has its name");
  await value("document.activeElement.select()");
  await write("orders");
  await until(() => guri.channelPath(id) === "orders", () => guri.channelPath(id));
});

test("the clock of a chat that says nothing is in line with its name", async () => {
  await has("#right .job .since");
  const middle = (selector) => value(`(({ y, height }) => Math.round(y + height / 2))(document.querySelector("#right .job ${selector}").getBoundingClientRect())`);
  expect(Math.abs(await middle(".since") - await middle("b"))).toBeLessThanOrEqual(1);
});

test("the note of an empty list among the links is in line with the rows of another one", async () => {
  const id = guri.channelId("orders");
  const startOf = (selector) => value(`(({ x }, { paddingLeft }) => Math.round(x + parseFloat(paddingLeft)))(document.querySelector('${selector}').getBoundingClientRect(), getComputedStyle(document.querySelector('${selector}')))`);
  const places = { left: [["favorites"], ["channels"], ["GET /wiki"], ["direct"]], links: ["favorites", "channels", "GET /wiki"], folded: { favorites: false, channels: false } };
  guri.editChannel(id, { favorite: false }, "emilia");
  await guri.call("PUT /sidebars", { places }, { person: "emilia" });
  await has("#left .note", "Drag here what you use the most");
  await has("#left .nested .name", "team-1");
  expect(await startOf("#left .note:not([hidden])")).toBe(await startOf("#left .nested .name"));
  guri.editChannel(id, { favorite: true }, "emilia");
  await guri.call("PUT /sidebars", {}, { person: "emilia" });
  await has("#left .titled", "Favorites");
});

test("a sidebar that was closed, or is a drawer now, is where it was left", async () => {
  const at = (top) => until(() => value(`document.querySelector("#left .list").scrollTop === ${top}`), `the list is at ${top}`);
  const tap = (button) => value(`document.querySelector('${button}').click()`); // the one of the drawer is not seen beside the conversation
  const drawn = () => value("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))"); // the browser says at each frame where a list is, and what is not seen any more
  const reopen = async () => {
    await drawn();
    await tap("#left .hide");
    await until(() => value('!document.querySelector("#left .list").clientHeight'), "it is closed");
    await drawn();
    await tap('[aria-label="Show the left sidebar"]');
  };
  await value('document.querySelector("#left .list").scrollTop = 500');
  await at(500);
  await reopen();
  await at(500);
  await cdp("Emulation.setDeviceMetricsOverride", { width: 700, height: 760, deviceScaleFactor: 1, mobile: false });
  await click('[aria-label="Show the left sidebar"]');
  await at(500);
  await reopen();
  await at(500);
});

test("a row says its whole name only while it is cut", async () => {
  await cdp("Emulation.clearDeviceMetricsOverride");
  const long = "team-with-a-name-that-is-much-longer-than-what-fits";
  guri.create(long, "emilia");
  guri.onChange();
  const row = (name) => `[...document.querySelectorAll("#left .channel .open")].find((one) => one.textContent.includes("${name}"))`;
  const said = async (name) => {
    await until(() => value(`Boolean(${row(name)})`), name);
    const at = await value(`(() => { ${row(name)}.scrollIntoView({ block: "center" }); const { x, y, height } = ${row(name)}.getBoundingClientRect(); return { x: x + 20, y: y + height / 2 }; })()`);
    await mouse("mouseMoved", { x: 650, y: 300 }, "none");
    await mouse("mouseMoved", at, "none");
    return value(`${row(name)}.title`);
  };
  expect([await said("team-2"), await said(long)]).toEqual(["", long]);
});

test("nothing failed in the page", () => expect(errors).toEqual([]));
