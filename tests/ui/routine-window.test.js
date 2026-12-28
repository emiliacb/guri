/** A routine that is open in the window, only with the keys. */
import { join } from "node:path";
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { findProgram } from "../../plugins/desktop/window.js";
import { createDesktop } from "../desktop.js";
import { addRoutine, createGateway, until } from "../setup.js";

const guri = createGateway();
const desktop = createDesktop(guri, undefined, ["1300", "800"]);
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

test.skipIf(!findProgram())("Tab reaches its actions, and Back goes to the list", async () => {
  await desktop.press("Routines");
  await sees("check the mail");
  await key("down");
  await key("enter");
  await sees("Last runs");
  await tabTo("pause beside");
  await key("enter");
  await sees("Paused");
  await tabTo("go back");
  await key("enter");
  await until(() => !shown().includes("Last runs"));
  await sees("Paused");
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

test.skipIf(!findProgram())("the date of its form is moved with buttons", async () => {
  await desktop.press("Routines");
  await sees("check the mail");
  await key("down");
  await key("enter");
  await sees("Last runs");
  await tabTo("edit beside");
  await key("enter");
  await sees("Next time");
  const date = () => desktop.nodes().find(({ t, label }) => t === "field" && label === "Next time").value;
  const before = date();
  await desktop.press("Date 1 1");
  await desktop.press("Hours -1 1");
  if (process.env.PICTURES) await ask({ picture: join(process.env.PICTURES, "window-picker.png") });
  expect(date()).toBeDefined();
  await desktop.press("save");
  await until(() => !shown().includes("How often"));
  expect(guri.find("c.path = ?", "routines").findLast(({ content }) => content.every).content.first).not.toBe(before);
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
