/** Changing between two gateways in the window. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { PASSWORD, client, createData, createGateway, until } from "../setup.js";
import { createWorkspaces } from "../../src/workspaces.js";

const [one, two] = [createGateway(createData()), createGateway(createData())];
const desktop = createDesktop(one);
const { press, sees, shown, write, nodes, said } = desktop;
const menu = async () => { await desktop.hear({ act: ["me"] }); };
const close = () => desktop.hear({ act: ["menu", "close"] });
/** The workspaces in the menu of the person, as they are said. */
async function listed() {
  await menu();
  const found = nodes().filter(({ role, checked }) => role === "menuitem" && checked !== undefined).map(({ label, checked }) => `${label}${checked ? " in front" : ""}`);
  await close();
  return found;
}
const hasDot = () => nodes().some(({ key: one }) => one === "news of others");
async function go(name) {
  await menu();
  await desktop.hear({ act: nodes().find(({ role, label }) => role === "menuitem" && label.startsWith(name)).do });
}
async function add(address) {
  await menu();
  await press("Add a workspace");
  for (const [i, text] of [address, "ana", PASSWORD].entries()) await desktop.hear({ typed: `form ${i}`, text, before: text.length, n: 1 });
  await desktop.hear({ act: ["form", "save"] });
}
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

test("with one the menu only adds another, and with two it goes to each one, as Cmd with its number does", async () => {
  expect(await listed()).toEqual([]);
  await write("half written");
  await add(two.url);
  await sees("garden");
  expect(shown()).not.toContain("kitchen");
  expect(desktop.text("draft")).toBe("");
  expect(await listed()).toEqual(["This computer", "Office in front"]);
  await desktop.hear({ act: said("keys")["cmd+1"] });
  await sees("kitchen");
  expect(desktop.text("draft")).toBe("half written");
  await go("Office");
  await sees("garden");
});

test("it opens again where it was", async () => {
  desktop.state = {};
  desktop.stop();
  await desktop.open();
  await sees("garden");
  expect(shown()).not.toContain("kitchen");
});

test("one that is opened while it is still getting in has only one connection", async () => {
  desktop.stop();
  desktop.state = {};
  const before = one.screens("emilia").length;
  await desktop.open();
  await desktop.hear({ act: ["nth workspace", 0] });
  await sees("kitchen");
  await Bun.sleep(300);
  expect(one.screens("emilia")).toHaveLength(before + 1);
  await go("Office");
  await sees("garden");
});

test("the name of the person has a dot when there is something new in another one, and the menu says how many messages name them", async () => {
  await until(() => desktop.state.open.size === 2 && [...desktop.state.open.values()].every(({ app }) => app.state.token), "both listen");
  expect(hasDot()).toBe(false);
  const channel = one.enter("terminal", "ana");
  one.send("nothing for anybody", { channel, author: "ana" });
  await until(hasDot, "the dot");
  expect((await listed())[0]).toBe("This computer, something new");
  one.send("@emilia look", { channel, author: "ana" });
  await until(async () => (await listed())[0] === "This computer, 1 for you", "the number");
});

test("a notification of the other one says its name, and a click on it goes there", async () => {
  const id = one.enter("kitchen", "emilia");
  const { app } = desktop.state.open.get(workspaces.list()[0].address);
  app.onNotify({ channel: id, title: "ana wrote", text: "look" });
  const notify = said("notify");
  app.onNotify({ channel: id, title: "ana wrote", text: "again" });
  expect(said("notify").id).toBe(notify.id); // it takes the place of the one before
  expect(notify.title).toBe("This computer: ana wrote");
  await desktop.hear({ act: ["told", Number(notify.id)] });
  await until(() => desktop.app.state.channel === id, "the channel of the notification");
  expect((await listed())[0]).toBe("This computer in front");
});

test("the menu moves the one that is open", async () => {
  await menu();
  await press("Move this workspace");
  await press("After Office");
  expect(await listed()).toEqual(["Office", "This computer in front"]);
  await menu();
  await press("Move this workspace");
  await press("Before Office");
  expect(await listed()).toEqual(["This computer in front", "Office"]);
});

test("the menu says which one does not answer, and it does not stop the others", async () => {
  const address = "http://127.0.0.1:1";
  workspaces.put({ name: "Gone", address, person: "emilia" });
  await workspaces.session(address).keep("a token");
  desktop.stop();
  await desktop.open();
  await sees("kitchen");
  await until(async () => (await listed())[2] === "Gone, Does not answer", "it says it");
  await go("Gone");
  await sees("could not reach");
  await sees("Log in to Gone");
  await press("Go to Office"); // its door leads to the others
  await sees("garden");
  await go("Gone");
  await sees("could not reach");
  await press("Leave this workspace");
  await sees("kitchen");
  await until(() => workspaces.list().length === 2, "it is not in the list");
  await go("Office");
  await sees("garden");
});

test("the one that is open is not added again, and leaving one closes its session and goes to the other", async () => {
  await add(two.url);
  await sees("This is the one that is open");
  await desktop.hear({ act: ["form", "cancel"] });
  const { token } = desktop.app.state;
  await menu();
  await press("Leave this workspace");
  await press("Leave");
  await sees("kitchen");
  await until(() => workspaces.list().length === 1, "it is not in the list");
  await until(async () => await client(two, token).status("GET /settings") === 401, "its session is closed");
  await until(async () => !(await listed()).length, "the menu has no list");
});
