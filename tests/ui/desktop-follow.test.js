/** What somebody else saves is seen in the window, also in the field, with the cursor in the same words. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop, hasEditor } from "../desktop.js";
import { findProgram } from "../../plugins/desktop/window.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const person = { person: "emilia" };
const isBuilt = Boolean(findProgram());
const desktop = createDesktop(guri, undefined, isBuilt ? ["800", "700"] : undefined);
const read = async () => (await guri.call("GET /wiki", { channel: guri.channelId("wiki/handbook") }, person)).page.body;
const save = async (text) => guri.call("PATCH /wiki/pages", { channel: guri.channelId("wiki/handbook"), text, from: (await read()).from }, person);

beforeAll(async () => {
  await guri.call("POST /wiki/pages", { name: "handbook", text: "alpha\n\nomega" }, person);
  await desktop.open();
  await desktop.login();
  await desktop.press("Wiki");
  await desktop.press("Handbook");
  await desktop.sees("omega");
}, 60_000);
afterAll(async () => {
  await desktop.stop();
  desktop.close();
  await guri.close();
});

test.skipIf(!hasEditor)("what is typed after somebody else saves goes where the cursor was", async () => {
  await desktop.press("mode");
  await until(() => desktop.sent.some((line) => line.note));
  await Bun.sleep(500);
  await desktop.key("main+down");
  await save("first\n\nalpha\n\nomega");
  await until(() => desktop.sent.some((line) => line.reopen));
  await Bun.sleep(500);
  await desktop.write("!");
  await desktop.press("mode");
  await until(async () => (await read()).text.includes("!"), "it is saved");
  expect((await read()).text).toBe("first\n\nalpha\n\nomega!");
}, 60_000);

test("a page that somebody else empties says that there is nothing", async () => {
  await save("");
  await desktop.sees("Nothing here yet");
});
