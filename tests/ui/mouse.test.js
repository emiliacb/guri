import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { createGateway, until } from "../setup.js";
import { ESCAPE, LEFT, createTerminal } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
const { chooses, click, copied, drag, listed, open, press, seen, sees, wheel } = terminal;

setDefaultTimeout(20_000);
beforeAll(async () => {
  for (const path of ["terminal/trip", "sales"]) guri.create(path, "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  guri.config.defaults.bots = ["guri", "helper"];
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

const place = () => seen().split("\n").at(-1);

test("the left sidebar does with the mouse what it does with the keys", async () => {
  await press("#terminal\r");
  await until(() => listed().includes("trip"));
  await click("▴", { after: "#sales" });
  await until(() => !listed().includes("trip"));
  await click("▾", { after: "#sales" });
  await until(() => listed().includes("trip"));
  await click("#sales");
  await until(() => place().includes("#sales"));
  await click("…", { after: "#sales" });
  await sees("New channel inside");
  await click("Rename");
  await press("boats\r");
  await until(() => guri.exists("boats"));
  await click("#terminal", { button: 2 });
  await sees("New channel inside");
  await click("guri"); // on nothing, it closes
  await until(() => !seen().includes("New channel inside"));
  await click("+", { after: "Direct messages" });
  await sees("@Guri");
  await press(ESCAPE);
  await click("▾", { after: "emilia" });
  await sees("Log out");
  await press(ESCAPE);
  await click("⚙");
  await sees("How others see you here");
  await press(ESCAPE);
  await until(() => seen().includes("Direct messages"));
});

test("what is over the conversation goes up, finds a channel and shows or hides the sidebar", async () => {
  guri.editChannel(guri.channelId("terminal/trip"), { goal: "see the sea" });
  await press("#terminal/trip\r");
  await sees("Goal: see the sea");
  await click("#terminal", { after: "◧" });
  await until(() => place().includes("#terminal") && !place().includes("trip"));
  await click("#terminal", { after: "◧" });
  await sees("Enter renames it · Escape cancels");
  await press(ESCAPE);
  expect(place()).not.toContain("@emilia"); // it is always the same person
  await click("#terminal", { after: " emilia " });
  await sees("Enter goes · ↑ ↓ choose · Escape cancels");
  await press(ESCAPE);
  await click("…", { after: "◧" });
  await sees("New channel inside");
  await press(ESCAPE);
  await click("◧");
  await until(() => !seen().includes("Direct messages"));
  await press(LEFT);
  await sees("Direct messages"); // while it has the keys
  await press("\x02");
  await press(ESCAPE);
  await until(() => seen().includes("Direct messages"));
});

test("a narrow terminal shows a sidebar with a click, and a click out of it hides it", async () => {
  terminal.rows.clear();
  terminal.screen.terminal.resize(80, 24);
  await until(() => seen().includes("◧") && !seen().includes("Direct messages"));
  await click("◧");
  await sees("Direct messages");
  await wheel("Direct messages");
  await press("\x0f");
  await click("Notify me of"); // the sidebar leaves room for the options
  await sees("All messages");
  await press(ESCAPE, ESCAPE, ESCAPE, LEFT);
  await press("\x1b[<0;60;10M", "\x1b[<0;60;10m"); // out of it
  await until(() => !seen().includes("Direct messages"));
  await click("◧");
  await sees("Direct messages");
  await click("▾", { after: "emilia" }); // in it
  await sees("Log out");
  await press(ESCAPE, ESCAPE, LEFT);
  await press("\x1b[<0;60;1M", "\x1b[<0;60;1m"); // on what is over the conversation
  await until(() => !seen().includes("Direct messages"));
  terminal.rows.clear();
  terminal.screen.terminal.resize(160, 24);
  await sees("Direct messages");
});

const NOTHING = ["\x1b[<0;90;6M", "\x1b[<0;90;6m"]; // a click in the middle of the conversation

test("a click outside only closes what is on top", async () => {
  await press("#terminal\r");
  await until(() => place().includes("#terminal"));
  await press("#");
  await chooses("#boats");
  await press(...NOTHING);
  await until(() => !seen().includes("╭"));
  expect(place()).toContain("#");
  await press("b");
  await sees("╭"); // it is another word
  await press(ESCAPE, "\x05\x15", "\x0f");
  await sees("Search inside");
  await click("◧");
  await until(() => !seen().includes("Search inside"));
  expect(seen()).toContain("Direct messages"); // the button did nothing
});

test("in the settings it closes a list, and not what is being written", async () => {
  await press("\x14");
  await sees("Security");
  await click("Color ", { after: "Full name" });
  await sees("Another one");
  await press(...NOTHING);
  await sees("Security");
  await click("Full name");
  await sees("Enter goes on");
  await press("Em", ...NOTHING);
  await sees("Enter goes on");
  await press(ESCAPE);
  await sees("Security");
  await press(ESCAPE, ESCAPE);
  await sees("Direct messages");
});

test("a channel that is dragged goes where it is left", async () => {
  const order = () => listed().filter((row) => row.startsWith("#")).join();
  const [first, second] = order().split(",");
  await drag(first, second);
  await until(() => order() === `${second},${first}`, order);
});

test("a click on a subchannel goes in", async () => {
  await press("#terminal\r");
  await sees("trip ›");
  await click("trip ›");
  await until(() => seen().split("\n").at(-1).includes("#terminal/trip"));
});

test("what a key does while an account is asked for is done with a click too", async () => {
  await press("#terminal\r");
  await sees("trip ›");
  await press("@helper do it\r");
  await sees("Connect your Mine account");
  await click("Tab copies");
  await until(() => existsSync(copied) && readFileSync(copied, "utf8") === "get a token");
  await click("Escape cancels");
  await until(() => !seen().includes("Connect your Mine account"));
  await press(ESCAPE, "\x05\x15");
  expect(seen()).not.toContain("do it");
});
