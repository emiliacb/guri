/** Changing between two gateways in the window. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { PASSWORD, client, createData, createGateway, until } from "../setup.js";
import { createWorkspaces } from "../../src/workspaces.js";

const [one, two] = [createGateway(createData()), createGateway(createData())];
const desktop = createDesktop(one);
const { key, press, sees, shown, write, nodes, said } = desktop;
const squares = () => nodes().filter(({ do: does }) => does?.[0] === "workspace").map(({ label, checked }) => `${label}${checked ? " in front" : ""}`);
const workspaces = createWorkspaces(one.dir, desktop.secrets, "desktop");

beforeAll(async () => {
  one.create("kitchen", "emilia");
  two.create("garden", "ana");
  await (await client(two).login("emilia")).ask("PUT /name", { name: "Office" });
  await desktop.open();
  await desktop.login();
  await sees("kitchen");
});
afterAll(() => {
  desktop.stop();
  desktop.close();
  one.close();
  two.close();
});

test("with one there is no column, and with two each square opens its own", async () => {
  expect(squares()).toEqual([]);
  await write("half written");
  await desktop.hear({ act: ["newWorkspace"] });
  await sees("Add a workspace");
  for (const [i, text] of [two.url, "ana", PASSWORD].entries()) await desktop.hear({ typed: `form ${i}`, text, before: text.length, n: 1 });
  await desktop.hear({ act: ["form", "save"] });
  await sees("garden");
  expect(shown()).not.toContain("kitchen");
  expect(desktop.text("draft")).toBe("");
  expect(squares()).toEqual(["This computer", "Office in front"]);
  expect(said("keys")["cmd+1"]).toEqual(["workspace", workspaces.list()[0].address]);
});

test("coming back finds what was half written, and it opens again where it was", async () => {
  await press("This computer");
  await sees("kitchen");
  expect(desktop.text("draft")).toBe("half written");
  await press("Office");
  await sees("garden");
  desktop.state = {};
  desktop.stop();
  await desktop.open();
  await sees("garden");
  expect(shown()).not.toContain("kitchen");
});

test("one that is not in front has a dot when there is something new", async () => {
  const hasDot = () => nodes().find(({ key }) => key === `workspace ${workspaces.list()[0].address}`).in.length > 1;
  await until(() => desktop.state.open.size === 2, "both listen");
  expect(hasDot()).toBe(false);
  one.send("@emilia look", { channel: one.enter("terminal", "ana"), author: "ana" });
  await until(hasDot, "the dot");
});

test("a notification of the other one says its name, and a click on it goes there", async () => {
  const id = one.enter("kitchen", "emilia");
  desktop.state.open.get(workspaces.list()[0].address).app.onNotify({ channel: id, title: "ana wrote", text: "look" });
  const notify = said("notify");
  expect(notify.title).toBe("This computer: ana wrote");
  await desktop.hear({ act: ["told", Number(notify.id)] });
  await until(() => desktop.app.state.channel === id, "the channel of the notification");
  expect(squares()[0]).toBe("This computer in front");
});
