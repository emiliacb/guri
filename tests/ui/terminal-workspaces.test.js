/** Changing between two gateways in the terminal. */
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SOCKET } from "../../src/server.js";
import { createTerminal, plain } from "../terminal.js";
import { PASSWORD, client, createData, createGateway, until } from "../setup.js";

const [one, two] = [createGateway(createData()), createGateway(createData())];
one.create("sales", "emilia");
two.create("garden", "emilia");
const three = createGateway(createData());
three.create("kitchen", "emilia");
const names = await Promise.all([one, two].map((guri) => client(guri).login("emilia")));
const rename = (i, name) => names[i].ask("PUT /name", { name });
await rename(0, "Home");
await rename(1, "Office");
const list = [{ name: "Home", address: join(one.dir, SOCKET) }, { name: "Office", address: two.url }];
writeFileSync(join(one.dir, "workspaces.json"), JSON.stringify({ list }));
const terminal = createTerminal(one);
const { click, open, press, sees, seen } = terminal;
const top = () => seen().split("\n")[0].trim();
const kept = () => JSON.parse(readFileSync(terminal.keychain, "utf8")).map(([place]) => place);
const asks = (text) => until(() => plain(terminal.output).includes(text), () => `${text} in:\n${plain(terminal.output).slice(-600)}`);
/** Closes it with Ctrl+C and opens it again. */
async function reopen() {
  if (terminal.screen.exitCode === null) terminal.screen.terminal.write("\x03");
  expect(await terminal.screen.exited).toBe(0);
  terminal.output = "";
  terminal.rows.clear();
}

setDefaultTimeout(20_000);
afterAll(() => {
  terminal.screen?.kill();
  one.close();
  two.close();
  three.close();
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

test("the row takes the keys: the arrows choose, Enter opens and Escape gives them back", async () => {
  await press("\x05\x15", "\x0c"); // Ctrl+L
  await sees("Workspaces");
  await press("\x1b[C", "\r");
  await sees("#garden");
  await press("\x0c", "\x1b", "typed");
  await sees("typed");
  await press("\x05\x15", "\x1b[Z"); // Shift+Tab goes to the part before the text
  await sees("Workspaces");
  await press("\t", "again");
  await sees("again");
  await press("\x05\x15");
  await click("Home");
  await sees("#sales");
});

test("a dot says that there is something new in the other one", async () => {
  expect(top()).toBe("1 Home   2 Office");
  two.send("@emilia look", { channel: two.enter("garden", "ana", true), author: "ana" });
  await until(() => /2 Office ●1/.test(top()), () => top()); // it names her
});

test("a name that changes in its gateway changes in the row, in front or not", async () => {
  await rename(1, "Harbor");
  await until(() => /^1 Home +2 Harbor/.test(top()), () => top());
  await rename(0, "House");
  await until(() => /^1 House +2 Harbor/.test(top()), () => top());
  await rename(0, "Home");
  await rename(1, "Office");
  await until(() => /^1 Home +2 Office/.test(top()), () => top());
});

test("the menu of the row moves one, and its number goes with it", async () => {
  await press("\x0c", "\x0f"); // Ctrl+L and Ctrl+O
  await click("Move");
  await click("After Office");
  await until(() => /^1 Office ●1 +2 Home$/.test(top()), () => top());
  await press("\x0c", "\x0f");
  await click("Move");
  await click("Before Office");
  await until(() => top().startsWith("1 Home"), () => top());
});

test("Ctrl+C keeps the sessions, each one by its address, and the next time nobody asks for a password", async () => {
  expect(kept().toSorted()).toEqual([join(one.dir, SOCKET), two.url].map((address) => `guri tui ${address}`).toSorted());
  await reopen();
  await terminal.launch();
  await sees("#sales");
  await until(() => /2 Office \S/.test(top()), "the other one is in too");
  expect(plain(terminal.output)).not.toContain("Password");
});

test("one is added by its address, going back leaves everything as it was, and leaving closes its session", async () => {
  const add = async () => { await sees("emilia "); await click("emilia"); await sees("Add a workspace"); expect(seen()).not.toContain("Leave"); await click("Add a workspace"); }; // in the menu of the person
  await add();
  await asks("The address of a guri");
  terminal.output = "";
  await press("\r");
  await sees("#sales");
  await add();
  await asks("The address of a guri");
  await press(`${three.url}\r`);
  await asks("Username");
  await press("emilia\r");
  await asks("Password");
  await press(`${PASSWORD}\r`);
  await sees("#kitchen");
  expect(top()).toMatch(/^1 Home .*3 This computer/);
  expect(three.sql("SELECT * FROM sessions")).toHaveLength(1);
  await click("Home");
  await sees("#sales");
  const { link } = await three.call("POST /invites", { name: "bea" }, { person: "emilia" });
  terminal.output = "";
  await add();
  await asks("The address of a guri");
  await press(`${link}\r`);
  await asks("Username");
  await press("bea\r");
  await asks("New password");
  await press("a new password\r");
  await asks("Again");
  await press("a new password\r"); // the invitation wins over the session that was there
  await sees("bea ");
  expect(top()).toMatch(/^1 Home .*3 This computer/);
  await until(() => three.sql("SELECT * FROM sessions").length === 1, "the session of before is closed");
  await press("\x0c", "\x0f"); // Ctrl+O
  await click("Leave");
  await click("Leave This computer");
  await sees("#sales");
  await until(() => !top().includes("3 "), () => top());
  expect(three.sql("SELECT * FROM sessions")).toHaveLength(0);
  expect(kept().join()).not.toContain(three.url);
});

test("a session that ends in the one that is not in front does not close the terminal", async () => {
  two.sessions.close("emilia", {});
  await until(() => !kept().join().includes(two.url), "it forgets that session");
  expect(terminal.screen.exitCode).toBeNull();
  await press("still here");
  await sees("still here");
});

test("when the one of the last time is away, it opens the one of this computer", async () => {
  await press("\x05\x15");
  await reopen();
  const address = "http://127.0.0.1:1";
  writeFileSync(join(one.dir, "workspaces.json"), JSON.stringify({ list: [...list, { name: "Gone", address }], front: { tui: address } }));
  await terminal.launch();
  await sees("#sales");
  await sees("Gone does not answer  Retry");
  expect(seen()).not.toContain("ECONNREFUSED");
});

test("one that takes the connection and never answers does not freeze it: it goes back, and offers to retry", async () => {
  await reopen();
  const silent = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 0, fetch: () => new Promise(() => {}) });
  writeFileSync(join(one.dir, "workspaces.json"), JSON.stringify({ list: [...list, { name: "Old laptop", address: silent.url.origin }] }));
  await terminal.launch();
  await sees("#sales");
  await press("half written");
  await click("Old laptop");
  await until(() => seen().includes("Old laptop does not answer  Retry"), () => seen(), 12_000);
  await sees("half written");
  silent.stop(true);
  await click("Retry");
  await until(() => seen().includes("Old laptop does not answer  Retry"), () => seen());
});
