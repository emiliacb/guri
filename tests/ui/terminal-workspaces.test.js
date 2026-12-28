/** Changing between two gateways in the terminal. */
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { SOCKET } from "../../src/server.js";
import { createTerminal, plain } from "../terminal.js";
import { PASSWORD, createData, createGateway, until } from "../setup.js";

const [one, two] = [createGateway(createData()), createGateway(createData())];
one.create("sales", "emilia");
two.create("garden", "emilia");
const list = [{ name: "Home", address: join(one.dir, SOCKET) }, { name: "Office", address: two.url }];
writeFileSync(join(one.dir, "workspaces.json"), JSON.stringify({ list }));
const terminal = createTerminal(one);
const { click, open, press, sees, seen } = terminal;

setDefaultTimeout(20_000);
afterAll(() => {
  terminal.screen?.kill();
  one.close();
  two.close();
});

test("the row on top has both, and Alt with a number or a click goes to one", async () => {
  await open();
  expect(seen().split("\n")[0].trim()).toBe("1 Home   2 Office");
  await press("half written");
  await sees("half written");
  terminal.output = "";
  terminal.screen.terminal.write("\x1b2");
  await until(() => plain(terminal.output).includes("Username"), "it asks who the person is there");
  expect(plain(terminal.output)).toContain("Log in to Office");
  await press("emilia\r");
  await until(() => plain(terminal.output).includes("Password"));
  await press(`${PASSWORD}\r`);
  await sees("#garden");
  expect(seen()).not.toContain("half written");
  await click("Home");
  await sees("#sales");
  await sees("half written");
  expect(seen()).not.toContain("garden");
  await click("#sales"); // the mouse knows that there is a row more
  await until(() => seen().split("\n")[1].includes("#sales"), () => `#sales open in:\n${seen()}`);
});

test("a session that ends in the one that is not in front does not close the terminal", async () => {
  two.sessions.close("emilia", {});
  await Bun.sleep(1_500); // it tries again after one second
  expect(terminal.screen.exitCode).toBeNull();
  await press("still here");
  await sees("still here");
});

test("when the one of the last time is away, it opens the one of this computer", async () => {
  terminal.screen.kill();
  await terminal.screen.exited;
  const address = "http://127.0.0.1:1";
  writeFileSync(join(one.dir, "workspaces.json"), JSON.stringify({ list: [...list, { name: "Gone", address }], front: { tui: address } }));
  terminal.output = "";
  terminal.rows.clear();
  await open();
  await sees("could not reach");
});
