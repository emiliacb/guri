import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { createGateway, until } from "../setup.js";
import { ESCAPE, createTerminal } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
const { chooses, click, copied, open, press, seen, sees, wheel } = terminal;

beforeAll(async () => {
  for (const path of ["terminal/trip", "sales"]) guri.create(path, "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  guri.config.channels["/"].bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  await open();
});
afterAll(() => terminal.screen.kill());

test("a click takes one of the drawer, and the wheel goes through it", async () => {
  await press("#");
  await chooses("#sales");
  await wheel("#sales", { after: "╭" });
  await chooses("#terminal");
  await click("#terminal/trip", { after: "╭" });
  await sees("#terminal/trip");
  await press("\r");
  await until(() => seen().split("\n").at(-1).includes("#terminal/trip"));
});

test("a click on a subchannel goes in", async () => {
  await press("#terminal\r");
  await sees("opened a subchannel");
  await click("no messages yet");
  await until(() => seen().split("\n").at(-1).includes("#terminal/trip"));
});

test("what a key does while an account is asked for is done with a click too", async () => {
  await press("#terminal\r");
  await sees("opened a subchannel");
  await press("@helper do it\r");
  await sees("Connect your Mine account");
  await click("Tab copies");
  await until(() => existsSync(copied) && readFileSync(copied, "utf8") === "get a token");
  await click("Escape cancels");
  await until(() => !seen().includes("Connect your Mine account"));
  await press(ESCAPE, "\x05\x15");
  expect(seen()).not.toContain("do it");
});
