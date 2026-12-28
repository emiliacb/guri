/** A routine that is open in the window, only with the keys. */
import { join } from "node:path";
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { findProgram } from "../../plugins/desktop/window.js";
import { createDesktop } from "../desktop.js";
import { addRoutine, createGateway, until } from "../setup.js";

const DARK = Boolean(process.env.DARK);
const guri = createGateway();
const desktop = createDesktop(guri, undefined, ["1300", "800", ...(DARK ? ["--dark"] : [])]);
const { ask, key, sees, shown } = desktop;

setDefaultTimeout(30_000);
beforeAll(async () => {
  if (!findProgram()) return;
  await addRoutine(guri);
  await desktop.open();
  await desktop.login();
});
afterAll(() => { desktop.stop?.(); desktop.close(); });

const focused = (node) => node.states?.includes("focused") ? node.key : node.children?.map(focused).find(Boolean);
/** Tab goes on from the field to each thing that a click does. */
async function tabTo(name) {
  let at;
  for (let i = 0; i < 80 && at !== name; i++) {
    await key("tab");
    at = focused((await ask({ tree: true })).tree);
  }
  expect(at).toBe(name);
}

test.skipIf(!findProgram())("Tab reaches its actions, and the list stays beside it", async () => {
  await desktop.press("Routines");
  await sees("check the mail");
  await key("down");
  await key("enter");
  await sees("Last runs");
  await tabTo("pause beside");
  await key("enter");
  await sees("Paused");
  const column = () => JSON.stringify(desktop.nodes().find((node) => node.key === "column"));
  expect(column()).toInclude("check the mail");
  expect(desktop.nodes().some((node) => node.key === "back to the list")).toBe(false);
  await tabTo("listing");
  await key("enter");
  await until(() => !column());
  await sees("Last runs");
  await desktop.press("listing");
  await until(() => column().includes("check the mail"));
});

test.skipIf(!findProgram())("it says that not all of the channel is there, and opens the whole of it", async () => {
  await addRoutine(guri, { text: "water the plants" }); // never written yet, so both are only in the channel of the plugin
  await desktop.press("Routines");
  await sees("water the plants");
  await key("down");
  await key("enter");
  await sees("Not all of this channel is shown.");
  await tabTo("whole channel");
  await key("enter");
  await until(() => !shown().includes("Last runs"));
});

test.skipIf(!findProgram())("the date of its form is chosen in a calendar, with the mouse and with the keys, or written", async () => {
  await desktop.press("Routines");
  await sees("check the mail");
  await key("down");
  await key("enter");
  await sees("Last runs");
  await tabTo("edit beside");
  await key("enter");
  await sees("Next time");
  const date = () => desktop.state.window.field("form 1").text;
  const picks = (name) => desktop.nodes().some((node) => node.key === name && node.checked);
  const before = date();
  const chosen = `2099-03-28 ${before.slice(11, 13)}:30`;
  await desktop.press("pick 1");
  await sees("January 2099");
  await desktop.press("pick 1");
  await until(() => !shown().includes("January 2099"));
  await desktop.press("pick 1");
  await desktop.press("next month");
  expect(date()).toBe(before); // only looked at
  await until(() => desktop.nodes().some(({ key: name }) => name === "day 2099-02-20"));
  await desktop.press("day 2099-02-20");
  await until(() => picks("day 2099-02-20"));
  await key("tab");
  await key("down");
  await key("tab");
  for (const one of ["down", "right", "pagedown"]) await key(one);
  await key("enter");
  expect(date()).toBe(chosen);
  await until(() => !shown().includes("March 2099"));
  await key("down");
  await sees("March 2099");
  if (process.env.PICTURES) await ask({ picture: join(process.env.PICTURES, `window-calendar-keys-${DARK ? "dark" : "light"}.png`) });
  await key("left");
  await key("escape");
  expect(date()).toBe(chosen); // as it was
  await desktop.press("pick 1");
  if (process.env.PICTURES) await ask({ picture: join(process.env.PICTURES, `window-calendar-${DARK ? "dark" : "light"}.png`) });
  await key("backspace");
  await key("backspace");
  await desktop.write("15");
  await until(() => !desktop.nodes().some((node) => node.key?.startsWith("time ") && node.checked)); // it is none of the ones to choose
  await key("enter");
  const written = date();
  expect(written).toEndWith(":15");
  await key("cmd+enter");
  await until(() => !shown().includes("How often"));
  expect(guri.find("c.path = ?", "routines").findLast(({ content }) => content.every).content.first).toBe(new Date(written.replace(" ", "T")).toISOString());
});

test.skipIf(!findProgram())("Enter in How often goes on to who does it", async () => {
  await desktop.press("Routines");
  await sees("check the mail");
  await key("down");
  await key("enter");
  await sees("Last runs");
  await tabTo("edit beside");
  await key("enter");
  await sees("How often");
  await tabTo("form 2");
  await key("enter");
  await until(async () => focused((await ask({ tree: true })).tree) === "choice 3");
  await key("escape");
});

test.skipIf(!findProgram())("a narrow window has the name of the view over its list, also after a channel", async () => {
  await desktop.ask({ do: "size", x: 760, y: 700 });
  await until(() => desktop.app.state.isNarrow);
  await desktop.press("Wiki");
  const header = () => JSON.stringify(desktop.nodes().find((node) => node.key === "header"));
  await until(() => desktop.app.state.center?.path);
  await until(() => header().includes('"Wiki"'), header);
  expect(header()).not.toInclude("Rename");
});
