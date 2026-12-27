/** A routine that is open in the window, only with the keys. */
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
  await desktop.press("row link GET /routines");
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
  await desktop.press("row link GET /routines");
  await sees("water the plants");
  await key("down");
  await key("enter");
  await sees("Not all of this channel is shown.");
  await tabTo("whole channel");
  await key("enter");
  await until(() => !shown().includes("Last runs"));
});
