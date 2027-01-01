/** The chats as the gateway has them, from who opens one to its end. Only the model is not real. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { chatWith, createGateway, provider, until } from "../setup.js";

const guri = createGateway();
const desktop = createDesktop(guri);
const { key, press, sees, shown, write } = desktop;
const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
const PAGE = "guri/emilia/page";
/** What the board has in a column. */
const inColumn = (title) => JSON.stringify(desktop.nodes().find((node) => node.key === `cards ${title}`) ?? "");

beforeAll(async () => {
  await desktop.open();
  await desktop.login();
  await sees("terminal");
  await press("#terminal");
});
afterAll(() => desktop.stop());

test("a chat asks, is answered here, and ends", async () => {
  const wait = Promise.withResolvers();
  provider.at = {
    terminal: [[chatWith({ goal: "people can buy", text: "make it", name: "page" })], "on its way", "it is there"],
    [PAGE]: [[call("chat/ask", { questions: [{ text: "Which price?", why: "It goes first.", options: [{ title: "Month" }, { title: "Year" }] }] })], "I asked", wait.promise, "ok"],
  };
  await write("@guri make the page");
  await key("enter");
  await sees("Which price?");
  await press("Board");
  await until(() => inColumn("Blocked").includes("people can buy"));

  await press("page");
  await sees("It goes first.");
  await key("2");
  await until(() => !shown().includes("It goes first."));
  await sees("Year"); // the options are gone, so it is the answer
  await press("Board");
  await until(() => inColumn("In progress").includes("people can buy"));

  wait.resolve([call("chat/done", { result: "in page.html" })]);
  await until(() => inColumn("Done").includes("in page.html"));
  expect(inColumn("In progress")).not.toContain("people can buy");
});

test("one that failed says what went wrong, and is skipped", async () => {
  provider.at = { terminal: [[chatWith({ goal: "it is out", text: "publish", name: "publish" })], "on its way", "well"], "guri/emilia/publish": [[call("chat/failed", { why: "there is no server" })], "ok"] };
  await press("#terminal");
  await write("@guri publish it");
  await key("enter");
  await press("Board");
  await until(() => inColumn("Blocked").includes("there is no server"));
  await press("publish");
  await sees("Try again");
  await sees("Archive and skip it");
  await sees("What waits for it goes on without it");
  await key("2");
  await press("Board");
  await until(() => !inColumn("Blocked").includes("publish"));
  expect(inColumn("Done")).not.toContain("publish"); // it is archived
});

test("a card goes to another column with the mouse and with the keys, and starts nothing", async () => {
  const nodes = (key) => desktop.nodes().find((node) => node.key === key);
  const { carries } = desktop.nodes().find(({ carries, label }) => carries && label === "page");
  const count = provider.requests.length;
  await desktop.hear({ act: [...nodes("column To do").takes, carries] }); // what the program says when it is left there
  await until(() => inColumn("To do").includes("people can buy"));
  expect(inColumn("Done")).not.toContain("people can buy");
  await key("down"); // the card is chosen
  await until(() => desktop.nodes().find((node) => node.key === `card ${carries.id}`).ring);
  for (const name of ["m", "right", "right", "escape"]) await key(name);
  expect(inColumn("To do")).toContain("people can buy");
  for (const name of ["m", "right", "right", "enter"]) await key(name);
  await until(() => inColumn("Blocked").includes("people can buy"));
  expect(provider.requests).toHaveLength(count);
});

test("the filters open beside the columns, and a card that is left between two others orders them by hand", async () => {
  const node = (key) => desktop.nodes().find((one) => one.key === key);
  const names = () => desktop.nodes().filter(({ carries }) => carries?.to === "center").map(({ label }) => label);
  const kept = async () => (await guri.call("GET /board", {}, { person: "emilia" })).filters.chosen;
  for (const name of ["first", "second"]) guri.create(`guri/emilia/${name}`, "emilia", "emilia", `${name} is done`);
  await until(() => names().includes("second"));
  await press("filters");
  await press("Name");
  await until(() => node("sort name").checked);
  const { carries } = desktop.nodes().find((one) => one.carries && one.label === "second");
  const { carries: above } = desktop.nodes().find((one) => one.carries && one.label === "first");
  expect([carries.column, carries.at > above.at]).toEqual([above.column, true]);
  await desktop.hear({ act: [...node(`place ${above.id}`).takes, carries, above.at] });
  await until(() => names().indexOf("second") < names().indexOf("first"));
  expect(node("sort hand").checked).toBe(true);
  await until(async () => (await kept()).sort === "hand");
  await press("Needs you");
  await until(async () => (await kept()).needs);
  expect(names()).toEqual(["second", "first"]); // the others are not waiting for anybody
  await press("clear");
  await until(() => names().includes("page"));
  await press("filters");
  expect(node("filter panel")).toBeUndefined();
});

test("one that waits for a time is in Blocked and in Waiting, with its time", async () => {
  provider.at = { terminal: [[chatWith({ goal: "it was sent", text: "send it", name: "mail" })], "on its way"], "guri/emilia/mail": [[call("chat/wait", { until: "2040-01-31T12:05" })], "later"] };
  await press("#terminal");
  await write("@guri send it");
  await key("enter");
  await press("work waiting");
  await sees("Waiting until 31 Jan");
  await press("Board");
  await until(() => /mail.*Waiting until 31 Jan/.test(inColumn("Blocked")));
});

test("its cards do not go to their place with what it asked for to open, and do with what changes right after", async () => {
  const place = inColumn("Done").includes("people can buy") ? "Blocked" : "Done";
  const { carries } = desktop.nodes().find((node) => node.carries && node.label === "page");
  const goes = async (title) => {
    const { drop } = (await guri.call("GET /board", {}, { person: "emilia" })).columns.find((column) => column.title === title);
    await guri.call(drop.path, { ...drop.input, [drop.as]: carries.id }, { person: "emilia" });
  };
  const moved = (from) => desktop.sent.slice(from).some(({ part, tree }) => part === "said" && JSON.stringify(tree).includes('"key":"board","moves":true'));
  await press("#terminal");
  await goes(place);
  await until(() => desktop.app.view("GET /board").stale);
  const from = desktop.sent.length;
  await press("Board");
  await until(() => inColumn(place).includes("people can buy"));
  expect(moved(from)).toBe(false);
  await goes("To do");
  await until(() => inColumn("To do").includes("people can buy"));
  expect(moved(from)).toBe(true);
});
