import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createDesktop } from "../desktop.js";
import { client, createGateway, until } from "../setup.js";

const BOARD = `export const board = () => ({ kind: "board", title: "Jobs", columns: [
  { title: "To do", cards: [{ id: 1, title: "one", text: "the first", agent: "guri", actions: [{ title: "drop", path: "POST /drop", input: { id: 1 }, confirm: "It goes away" }] }] },
  { title: "Doing", cards: [] }, { title: "Done", cards: [{ id: 2, title: "two", actions: [{ title: "drop", path: "POST /drop", input: { id: 2 }, confirm: "It goes away" }] }] }] });
export const drop = ({ id }, { guri }) => { guri.dropped = id; return {}; };`;
const PATHS = {
  "GET /jobs": { function: "board", by: "person", help: "jobs", view: "Jobs", kind: "board", icon: "board", place: "center", order: 0 },
  "POST /drop": { function: "drop", by: "person", params: ["id"], help: "drops one" },
};

const guri = createGateway();
const desktop = createDesktop(guri);
const { focus, key, press, sees, shown, write } = desktop;

beforeAll(async () => {
  const folder = join(guri.dir, "plugins", "jobs");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "plugin.json"), JSON.stringify(PATHS));
  writeFileSync(join(folder, "jobs.js"), BOARD);
  guri.create("sales", "emilia");
  const emilia = await client(guri).login("emilia");
  await emilia.ask("POST /routines", { first: "09:00", every: "1d", text: "@guri check the mail" });
  await desktop.open();
  await desktop.login();
  await sees("sales");
});
afterAll(() => desktop.stop());

test("the links over the search open a view, and Escape goes back", async () => {
  await press("Routines");
  await sees("@guri check the mail");
  expect(shown()).not.toContain("No channel is open");
  await key("escape");
  await sees("No channel is open");
});

test("the arrows choose a row, and an action that cannot be undone asks first", async () => {
  await press("Routines");
  await key("down");
  await press("Stop");
  await sees("It will not be written again.");
  await key("enter");
  await until(() => !shown().includes("check the mail"));
  await key("down"); // there is nothing to choose
  await key("up");
  await sees("Routines");
});

test("a board has its columns, and the arrows go through them", async () => {
  await press("Jobs");
  for (const title of ["To do", "Doing", "Nothing", "two"]) await sees(title);
  await key("right");
  await key("left");
  await key("enter");
  await sees("It goes away.");
  await key("enter");
  await until(() => guri.dropped === 1);
});

test("a page is created, written and changed where it is read", async () => {
  await press("Wiki");
  await press("New page");
  await write("Lisbon trip");
  await key("enter");
  await sees("Nothing here yet. Write the page, or ask an agent to do it.");
  expect(desktop.nodes().some(({ key: name }) => name === "draft")).toBe(false);
  await press("Write the page");
  await until(() => focus() === "edit");
  await write("We go in **May**, see [[food]]");
  await key("cmd+enter");
  await sees("We go in ");
  await sees("Written by emilia, ");
  await press("Edit");
  await write(" and [[museums]]");
  await key("cmd+enter");
  await sees("Changed by emilia, ");
});

test("a link goes to its page, and creates it if there is none", async () => {
  const [run] = desktop.nodes().flatMap(({ runs }) => runs ?? []).filter(({ s }) => s === "food");
  expect(run.help).toBe("There is no page with this name. A click makes it");
  await desktop.hear({ act: run.do });
  await until(() => guri.exists("wiki/food"));
  await sees("Food");
  guri.editChannel(guri.channelId("wiki/food"), { goal: "where to eat" }, "emilia");
  await sees("Goal: where to eat");
  await press("lisbon trip");
  await sees("We go in ");
});

test("Ctrl+X gives the arrows what is on the page", async () => {
  await key("down");
  await key("enter"); // the first link
  await sees("Nothing here yet.");
  await press("lisbon trip");
  await sees("We go in ");
});

test("a page goes back to what it said before", async () => {
  await press("page changes");
  await sees("Changes of Lisbon trip");
  await key("enter");
  await sees("Restore what it said before");
  await key("r");
  await until(() => !shown().includes("Changes of"));
  await sees("We go in ");
  expect(shown()).not.toContain("museums");
});

test("the headings of a page go to their place, and below it is who links to it", async () => {
  const channel = guri.channelId("wiki/food");
  await guri.call("PATCH /wiki/pages", { channel, text: "# Fish\n\nGrilled\n\n# Bread\n\nOn the [[lisbon trip]]", from: "0.0" }, { person: "emilia" });
  await desktop.hear({ act: ["center", "follow", `page ${channel}`] });
  await sees("On this page");
  const bread = desktop.nodes().find(({ key: name }) => name === "to heading 1");
  for (const _ of [1, 2]) {
    desktop.sent.length = 0;
    await desktop.hear({ act: bread.do });
    await until(() => desktop.said("top") === "heading 1");
  }
  await press("lisbon trip");
  await sees("Links to this page");
  await desktop.hear({ act: desktop.nodes().find(({ key: name }) => name === "row 0 0").do });
  await sees("Grilled");
});

test("the pages are found by what they say", async () => {
  await press("Search the pages…");
  await write("grilled");
  await sees("Fish Grilled Bread");
  await key("enter");
  await sees("On this page");
  await press("lisbon trip");
  await sees("We go in ");
});

test("a page gets another name, and one inside it, from its options", async () => {
  const more = async (name, option) => {
    await desktop.hear({ act: ["center", "inside", guri.channelId(name)] });
    await press(option);
    await until(() => focus() === "naming");
  };
  await more("wiki/food", "Rename…");
  expect(desktop.text("naming")).toBe("food");
  desktop.state.window.write("naming", "");
  await write("places to eat");
  await key("enter");
  await until(() => guri.exists("wiki/places to eat"));
  await sees("Places to eat");
  await more("wiki/places to eat", "New page inside…");
  await write("breakfast");
  await key("enter");
  await until(() => guri.exists("wiki/places to eat/breakfast"));
  await sees("Breakfast");
  expect(shown()).not.toContain("wiki/");
  await desktop.hear({ act: desktop.nodes().find(({ help }) => help === "Go to Places to eat").do });
  await until(() => desktop.state.state.channel === guri.channelId("wiki/places to eat"));
});

test("Ctrl+O has the options of the page that the arrows chose", async () => {
  await press("Wiki");
  await key("up");
  await key("up"); // over the one that makes a page
  const chosen = desktop.nodes().find(({ key: name, ring }) => ring && /^page \d/.test(name)).key;
  await key("ctrl+o");
  await press("New page inside…");
  await write("notes");
  await key("enter");
  await until(() => guri.exists(`${guri.channelPath(Number(chosen.slice("page ".length)))}/notes`));
});

test("what was written in the input is still there after an agent is asked about a page", async () => {
  await press("guri");
  await write("and be quick");
  await press("Wiki");
  await press("Ask an agent");
  await until(() => /^In the page \[\[.+, and be quick$/.test(desktop.text("draft")), "both texts");
  desktop.hear({ typed: "draft", text: "", before: 0, n: 99 });
});

test("with more than one agent, the one to ask about a page is chosen", async () => {
  guri.saveAgent({ name: "helper", model: guri.agent("guri").model, password: null });
  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, "/": { ...guri.config.channels["/"], bots: ["guri", "helper"] } } });
  guri.refreshViewOf("wiki");
  guri.onChange();
  await press("Wiki");
  await press("Ask an agent");
  await sees("@helper");
  await write("help");
  await key("enter");
  await until(() => desktop.text("draft").startsWith("In the page [["), "the text for the agent");
});


test("[[ completes the name of a page, with the keys and with the mouse", async () => {
  await press("Wiki");
  await press("Lisbon trip");
  await press("Edit");
  await until(() => focus() === "edit");
  await write(" [[lisb");
  await until(() => desktop.nodes().some(({ key: name }) => name === "fits 0"), "the page that fits");
  await key("enter");
  await write(" and [[lisb");
  await until(() => desktop.nodes().some(({ key: name }) => name === "fits 0"), "the page that fits again");
  await press("fits 0");
  await until(() => !desktop.nodes().some(({ key: name }) => name === "fits 0"), "nothing else to choose");
  await key("cmd+enter");
  await until(() => !desktop.nodes().some(({ key: name }) => name === "writing edit"), "the page saved");
  expect(guri.find("m.content ->> '$.text' LIKE '%[[Lisbon trip]] and [[Lisbon trip]]'")).toHaveLength(1);
});
