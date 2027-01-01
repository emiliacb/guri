/** The edges of the sidebars, in the page, the window and the terminal: each one keeps the width for the next time. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { findProgram } from "../../plugins/desktop/window.js";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const { cdp, close, errors, has, login, mouse, open, opens, press, value, write } = createBrowser(guri);

setDefaultTimeout(60_000);
beforeAll(async () => {
  for (const name of ["sales", "ideas"]) guri.create(name, "emilia");
  await open();
  await login();
  await write("#sales");
  await opens("#sales");
});
afterAll(async () => {
  await close();
  guri.close();
});

const widths = () => value('["left", "right"].map((id) => document.getElementById(id).offsetWidth).join()');
const are = (wanted) => until(async () => await widths() === wanted, `${wanted} wide`);
const edgeOf = (side) => value(`(() => { const { x, width } = document.querySelector("#${side} .edge").getBoundingClientRect(); return { x: x + width / 2, y: 300 }; })()`);

/** Drags an edge, and says how wide the sidebars are before it is let go. */
async function drag(side, by) {
  const from = await edgeOf(side);
  const to = { x: from.x + by, y: 300 };
  await mouse("mousePressed", from);
  await mouse("mouseMoved", { x: from.x + by / 2, y: 300 });
  await mouse("mouseMoved", to);
  const seen = await widths();
  await mouse("mouseReleased", to);
  return seen;
}

test("in the page the edge goes with the mouse until the least and the most, and the field keeps the keys", async () => {
  expect(await widths()).toBe("248,264");
  expect(await drag("left", 60)).toBe("308,264");
  expect(await drag("right", -40)).toBe("308,304");
  expect(await value("document.activeElement.id")).toBe("field");
  await cdp("Page.reload");
  await has("#left .row", "sales");
  await are("308,304");
  expect(await drag("left", -300)).toBe("200,304");
  expect(await drag("right", 300)).toBe("200,220");
  expect(await drag("left", 600)).toBe("420,220");
});

test("two clicks give back the first width, and the keys move the edge of the sidebar that has them", async () => {
  const at = await edgeOf("left");
  for (const clickCount of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount });
  await are("248,220");
  const move = async (key, code) => { for (const type of ["rawKeyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code, modifiers: 9 }); };
  await move("ArrowRight", 39); // it is for the text
  await are("248,220");
  await press("ArrowRight");
  await move("ArrowLeft", 37);
  await are("248,236");
  for (const _ of "12") await move("ArrowRight", 39);
  await are("248,220");
  await press("Escape");
  await press("ArrowLeft");
  await move("ArrowRight", 39);
  await are("264,220");
  await move("ArrowLeft", 37);
  await are("248,220");
  await press("Escape");
  expect(await value("document.activeElement.id")).toBe("field");
});

test("a narrow page has its drawers as always, without edges", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
  await until(() => value('Boolean(document.querySelector(".drawer #left"))'), "the drawers");
  expect(await value('[...document.querySelectorAll(".edge")].some((edge) => edge.checkVisibility())')).toBe(false);
  await cdp("Emulation.clearDeviceMetricsOverride");
  expect(errors).toEqual([]);
});

test.skipIf(!findProgram())("in the window the edge goes with the mouse, and the next window has that width", async () => {
  const desktop = createDesktop(guri, undefined, ["1300", "700"]);
  const seen = () => ["left", "right"].map((key) => desktop.nodes().find((node) => node.key === `panel ${key}`).w).join();
  const pull = async (x, to, y = 300) => {
    await desktop.ask({ do: "down", x, y });
    await desktop.ask({ do: "move", x: to, y });
    await desktop.ask({});
    const now = seen();
    await desktop.ask({ do: "up", x: to, y });
    return now;
  };
  await desktop.open();
  await desktop.login();
  await desktop.sees("ideas");
  expect(seen()).toBe("248,264");
  expect(await pull(256, 316)).toBe("308,264");
  expect(await pull(1300 - 274, 1300 - 334)).toBe("308,324");
  await desktop.write("the field has the keys");
  expect(desktop.state.window.field("draft").text).toBe("the field has the keys");
  desktop.stop();
  desktop.close();
  desktop.state = {};
  await desktop.open();
  await until(() => desktop.nodes().some((node) => node.key === "left"));
  expect(seen()).toBe("308,324");
  expect(await pull(316, 306, 20)).toBe("298,324"); // where the window is dragged too
  expect(await pull(306, 10)).toBe("200,324");
  await desktop.ask({ do: "hold" }); // or half a second goes by after each click
  for (const tox of [208, 209]) await desktop.ask({ do: "drag", x: 208, y: 300, tox, toy: 300 }); // a hand moves a bit in a click
  await desktop.ask({ do: "go on" });
  await until(() => seen() === "248,324", seen);
  await desktop.state.window.write("draft", "");
  await desktop.key("alt+shift+right"); // it is for the text
  await desktop.key("left");
  await desktop.key("alt+shift+right");
  await until(() => seen() === "264,324", seen);
  desktop.stop();
  desktop.close();
});

test("in the terminal the line goes with the mouse, and the next terminal has that width", async () => {
  const terminal = createTerminal(guri);
  const line = () => terminal.seen().split("\n")[10].indexOf("│") + 1;
  const pull = (from, to) => terminal.press(`\x1b[<0;${from};11M`, `\x1b[<32;${to};11M`, `\x1b[<0;${to};11m`);
  const is = (wanted) => until(() => line() === wanted, () => `the line in ${wanted}, and not in ${line()}`);
  await terminal.open();
  await is(24);
  await pull(24, 40);
  await is(40);
  terminal.screen.kill();
  await terminal.screen.exited;
  terminal.output = "";
  terminal.rows.clear();
  await terminal.open();
  await is(40);
  await pull(40, 2);
  await is(16);
  await pull(16, 16);
  await pull(16, 16);
  await is(24);
  await terminal.press("\x1b[D", "\x1b[1;4C");
  await is(26);
  await terminal.press("\x1b[1;4D", "\x1b[1;4D");
  await is(22);
  terminal.screen.kill();
});
