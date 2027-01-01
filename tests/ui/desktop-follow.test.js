/** The program opens the field again with what somebody else saves, with the cursor in the same words. */
import { expect, test } from "bun:test";
import { createDesktop, hasEditor } from "../desktop.js";
import { createGateway, until } from "../setup.js";

test.skipIf(!hasEditor)("what is typed after somebody else saves goes where the cursor was", async () => {
  const guri = createGateway();
  const person = { person: "emilia" };
  await guri.call("POST /wiki/pages", { name: "handbook", text: "alpha\n\nomega" }, person);
  const desktop = createDesktop(guri, undefined, ["800", "700"]);
  await desktop.open();
  await desktop.login();
  await desktop.press("Wiki");
  await desktop.press("Handbook");
  await desktop.sees("omega");
  await desktop.press("mode");
  await until(() => desktop.sent.some((line) => line.note));
  await Bun.sleep(500);
  await desktop.key("cmd+down");
  const channel = guri.channelId("wiki/handbook");
  const read = async () => (await guri.call("GET /wiki", { channel }, person)).page.body;
  await guri.call("PATCH /wiki/pages", { channel, text: "first\n\nalpha\n\nomega", from: (await read()).from }, person);
  await until(() => desktop.sent.some((line) => line.reopen));
  await Bun.sleep(500);
  await desktop.write("!");
  await desktop.press("mode");
  await until(async () => (await read()).text.includes("!"), "it is saved");
  expect((await read()).text).toBe("first\n\nalpha\n\nomega!");
  await guri.call("PATCH /wiki/pages", { channel, text: "", from: (await read()).from }, person);
  await desktop.sees("Nothing here yet");
  desktop.close();
  await desktop.stop();
  await guri.close();
}, 60_000);
