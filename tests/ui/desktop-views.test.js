import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createDesktop } from "../desktop.js";
import { client, createGateway, listView, until } from "../setup.js";

const BOARD = `export const board = () => ({ kind: "board", title: "Jobs", columns: [
  { title: "To do", cards: [{ id: 1, title: "one", text: "the first", agent: "guri", actions: [{ title: "drop", path: "POST /drop", input: { id: 1 }, confirm: "It goes away" }] }] },
  { title: "Doing", cards: [] }, { title: "Done", cards: [{ id: 2, title: "two", actions: [{ title: "drop", path: "POST /drop", input: { id: 2 }, confirm: "It goes away" }] }] }] });
export const drop = ({ id }) => { globalThis.droppedForTests = id; return {}; };`;
const PATHS = {
  "GET /jobs": { function: "board", by: "member", help: "jobs", view: "Jobs", kind: "board", icon: "board", place: "center", order: 0 },
  "POST /drop": { function: "drop", by: "member", params: ["id"], help: "drops one" },
};

const guri = createGateway();
const desktop = createDesktop(guri);
const { focus, key, press, sees, shown, write } = desktop;

const mode = async (name) => {
  await press("channel options");
  await press(name);
};
/** Gives the keys to the field of the page that is open. */
const writes = async () => {
  await mode("Live preview");
  await key("ctrl+x");
  await key("enter");
  await until(() => focus() === "note");
};
/** Saves it, and reads it. */
const saves = async () => {
  await key("main+enter");
  await until(() => !desktop.nodes().some(({ key: name }) => name === "save the change"), "the page saved");
  await key("escape");
  await mode("Preview");
};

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

test("the links over the channels open a view, and Escape goes back", async () => {
  await press("Routines");
  await sees("check the mail");
  expect(desktop.nodes().some(({ key: name }) => name === "start")).toBe(false);
  await key("escape");
  await desktop.isHome();
});

test("the arrows choose a row, and an action that cannot be undone asks first", async () => {
  await press("Routines");
  await key("down");
  await key("s");
  await sees("It will not be written again");
  await key("enter"); // Cancel, which is chosen
  await until(() => !shown().includes("It will not be written again"));
  expect(shown()).toContain("check the mail");
  await key("s");
  await sees("It will not be written again");
  await key("left");
  await key("enter");
  await until(() => !shown().includes("check the mail"));
  await key("down"); // there is nothing to choose
  await key("up");
  await sees("Routines");
});

test("a board has its columns, and the arrows go through them", async () => {
  await press("Jobs");
  for (const title of ["To do", "Doing", "Nothing", "two"]) await sees(title);
  await key("right"); // the first card
  await key("right");
  await key("left");
  await key("enter");
  await sees("It goes away.");
  await key("left");
  await key("enter");
  await until(() => globalThis.droppedForTests === 1);
});

test("a page is created, written and changed where it is read", async () => {
  await press("Wiki");
  await press("More of Wiki");
  await press("New page");
  await write("Lisbon trip");
  await key("enter");
  await sees("Nothing here yet.");
  expect(desktop.nodes().some(({ key: name }) => name === "draft")).toBe(false);
  await writes();
  await write("We go in **May**, see [[food]]");
  await saves();
  await sees("We go in ");
  await sees("Edited and verified by emilia, ");
  await writes();
  await write(" and [[museums]]");
  await saves();
  await sees("museums");
  await sees("Edited and verified by emilia, ");
  await writes();
  await press("Rename this page"); // its title, which gets another name in its place
  await until(() => focus() === "small name");
  desktop.state.window.write("small name", ""); // the window selects what is there
  await write("Porto trip");
  await key("enter");
  await sees("Porto trip");
  await press("Rename this page");
  await until(() => focus() === "small name");
  desktop.state.window.write("small name", "");
  await write("Lisbon trip");
  await key("enter");
  await sees("Lisbon trip");
  await press("Done");
});

test("a link goes to its page, and creates it if there is none", async () => {
  const [run] = desktop.nodes().flatMap(({ runs }) => runs ?? []).filter(({ s }) => s === "food");
  expect(run.help).toBe("There is no page with this name. A click makes it");
  await desktop.hear({ act: run.do });
  await until(() => guri.exists("wiki/food"));
  await sees("Food");
  guri.editChannel(guri.channelId("wiki/food"), { goal: "where to eat" }, "emilia");
  await sees("Goal: where to eat");
  await press("Lisbon trip");
  await sees("We go in ");
});

test("Ctrl+X gives the arrows what is on the page", async () => {
  await key("down"); // the text
  await key("down");
  await key("enter"); // the first link
  await sees("Nothing here yet.");
  await press("Lisbon trip");
  await sees("We go in ");
});

test("a page goes back to what it said before", async () => {
  await press("page changes");
  await sees("Changes of Lisbon trip");
  await key("down");
  await key("enter");
  await sees("Restore what it said before");
  await key("r");
  await until(() => !shown().includes("Changes of"));
  await until(() => !shown().includes("museums"), "what it said before");
  await sees("We go in ");
});

test("a page opens in the mode of the person, and source and live preview are one field", async () => {
  await writes();
  await write(" half");
  const { n } = desktop.state.window.field("note");
  await key("escape");
  await mode("Preview");
  await until(() => !desktop.nodes().some(({ t }) => t === "note"), "the preview");
  await sees("half");
  await mode("Source");
  await until(() => desktop.said("marks") === true, "its marks");
  expect(desktop.state.window.field("note").n).toBe(n);
  await press("Cancel");
  await mode("Preview");
  expect(shown()).not.toContain("half");
});

test("a link in live preview goes to its page or opens its address, and never one that would run", async () => {
  await writes();
  await write(" [run](javascript:alert(1)) [there](https://there.example)");
  for (const link of ["javascript:alert(1)", "data:text/html,hello"]) await desktop.hear({ act: ["note", "follow", link] });
  expect(desktop.said("open")).toBeUndefined();
  await desktop.hear({ act: ["note", "follow", "https://there.example"] });
  expect(desktop.said("open")).toBe("https://there.example");
  await press("Cancel");
  await mode("Preview");
});

test("a page is verified with the mouse and with v, by who did not edit it", async () => {
  const verify = async (by) => {
    const { page } = await guri.call("GET /wiki", { channel: guri.channelId("wiki/Lisbon trip") }, { person: "emilia" });
    await guri.call("POST /wiki/pages/verify", { channel: page.channel, from: page.body.from }, by);
  };
  const agent = { bot: "guri", tool: true, starter: "emilia", channel: guri.enter("guri/emilia", "emilia") };
  await press("Verify");
  await sees("· Verified by emilia, ");
  await verify(agent);
  await sees("· Verified by guri, ");
  await press("Verify");
  await sees("· Verified by emilia, ");
  await writes();
  await write(".");
  await until(() => !shown().includes("Verified by"));
  await press("Cancel");
  await mode("Preview");
  await sees("· Verified by emilia, ");
  await press("page changes");
  await sees("guri verified it, ");
  for (const pressed of ["down", "down", "down", "down", "enter"]) await key(pressed);
  await sees("Restore what it said before");
  await key("r");
  await sees("museums");
  await sees("Edited and verified by emilia, ");
});

test("the headings of a page go to their place, and below it is who links to it", async () => {
  const channel = guri.channelId("wiki/food");
  await guri.call("POST /wiki/pages", { name: "recipes", text: "## Soup\n\nhot\n\n## Cake\n\nsweet" }, { person: "emilia" });
  await guri.call("PATCH /wiki/pages", { channel, text: "![[recipes]]\n\n# Fish\n\nGrilled\n\n## Bread\n\nOn the [[lisbon trip]]", from: "0.0" }, { person: "emilia" });
  await press("Food");
  await sees("Grilled");
  await sees("Soup");
  for (const _ of [1, 2]) {
    desktop.sent.splice(0, desktop.sent.length, ...desktop.sent.filter((line) => !line.top));
    await desktop.hear({ act: ["center", "follow", "heading 1"] });
    await until(() => desktop.said("top") === "heading 1");
  }
  const titles = () => desktop.nodes().filter(({ key: name }) => name?.startsWith("outline "));
  expect(titles().map(({ label }) => label)).toEqual(["Fish", "Bread"]);
  expect(new Set(titles().map(({ pl }) => pl)).size).toBe(1); // the deeper one begins where the others do
  desktop.sent.splice(0, desktop.sent.length, ...desktop.sent.filter((line) => !line.top));
  await press("on this page"); // beside Edit, it closes the list
  await until(() => !titles().length);
  await press("on this page");
  await until(() => titles().length === 2);
  await press("outline 0");
  await until(() => desktop.said("top") === "heading 0");
  await desktop.hear({ act: ["center", "read", 1, false, true] });
  expect(titles().map((node) => node.in[1].color)).toEqual(["quiet", "text"]);
  await press("Lisbon trip");
  await sees("Links to this page");
  await desktop.hear({ act: desktop.nodes().find(({ key: name }) => name === "row 0 0").do });
  await sees("Grilled");
});

test("a letter does nothing on a page, and nothing is framed until an arrow chooses", async () => {
  const framed = () => desktop.nodes().filter((node) => node.chosen === true || node.ring).map(({ key: name }) => name);
  const letters = () => Object.keys(desktop.state.window.said?.("keys") ?? desktop.said("keys") ?? {}).filter((name) => /^[a-z]$/.test(name));
  await listView(guri);
  await press("Food");
  await sees("Grilled");
  await desktop.hear({ act: ["center", "follow", "heading 1"] });
  expect(framed().filter((name) => /^(heading|outline) /.test(name))).toEqual([]);
  await key("down");
  expect(framed()).toContain("outline 1"); // where the click went
  expect(letters()).toEqual([]);
  await press("channel options"); // a click somewhere else
  await sees("Copy the page");
  expect(framed()).not.toContain("outline 1");
  await key("escape");
  await press("Lisbon trip");
});

test("the pages are found by what they say", async () => {
  await key("/");
  await write("grilled");
  await sees("Fish Grilled Bread");
  await sees("Pages");
  await key("enter");
  await until(() => desktop.nodes().some(({ key: name }) => name === "heading 0"));
  await press("Lisbon trip");
  await sees("We go in ");
});

test("a page gets another name, and one inside it, from its options", async () => {
  const more = async (name, option) => {
    const id = guri.channelId(name);
    await desktop.hear({ act: ["options", id, `row ${id}`, "left"] });
    await press(option);
    await until(() => focus() === "naming");
  };
  await more("wiki/food", "Rename");
  expect(desktop.text("naming")).toBe("Food");
  desktop.state.window.write("naming", "");
  await write("places to eat");
  await key("enter");
  await until(() => guri.exists("wiki/places to eat"));
  await sees("Places to eat");
  await more("wiki/places to eat", "New page inside");
  await write("breakfast");
  await key("enter");
  await until(() => guri.exists("wiki/places to eat/breakfast"));
  await sees("Breakfast");
  expect(shown()).not.toContain("wiki/");
  await desktop.hear({ act: desktop.nodes().find(({ label, do: action }) => label === "Places to eat" && action?.[0] === "go").do });
  await until(() => desktop.app.state.channel === guri.channelId("wiki/places to eat"));
});

test("Ctrl+O has the options of the page that the arrows chose", async () => {
  await press("Lisbon trip");
  await key("left"); // to the pages, which are at the left
  await key("down");
  const chosen = desktop.nodes().find(({ key: name, ring }) => ring && /^row \d/.test(name)).key;
  await key("ctrl+o");
  await press("New page inside");
  await write("notes");
  await key("enter");
  await until(() => guri.exists(`${guri.channelPath(Number(chosen.slice("row ".length)))}/notes`));
});

test("the program is told once what completes the links, and gets the pages for both fields", async () => {
  await press("Breakfast");
  await press("Lisbon trip");
  const links = desktop.sent.filter(({ plugin }) => plugin?.name === "links");
  expect(links.map(({ plugin }) => plugin.draft)).toEqual([false, true]);
  for (const draft of [false, true]) {
    await desktop.hear({ asks: { number: "7", path: "/links/find?q=lisb", draft } });
    await until(() => desktop.said("answer")?.draft === draft, "its answer");
    expect(desktop.said("answer")).toMatchObject({ number: "7", card: { options: [{ title: "Lisbon trip" }] } });
  }
});

test("what somebody else saves shows at once, also with the cursor in the page", async () => {
  await writes();
  const { page } = await guri.call("GET /wiki", { channel: guri.channelId("wiki/Lisbon trip") }, { person: "emilia" });
  await guri.call("PATCH /wiki/pages", { channel: page.channel, text: "theirs", from: page.body.from }, { person: "emilia" });
  await until(() => desktop.text("note") === "theirs");
  await sees("Verify");
  await desktop.hear({ within: false });
});

test("v does not verify what is half written", async () => {
  await writes();
  const text = desktop.text("note");
  const verifiedAt = () => guri.call("GET /wiki", { channel: guri.channelId("wiki/Lisbon trip") }, { person: "emilia" }).then(({ page }) => page.verified?.at);
  const before = await verifiedAt();
  await write(" half");
  await desktop.hear({ act: ["note", "press", "escape"] });
  await desktop.hear({ within: false });
  await key("v");
  await Bun.sleep(50);
  expect([await verifiedAt(), shown().includes("Verify"), desktop.text("note")]).toEqual([before, false, `${text} half`]);
  await press("Cancel");
  await sees("Verify");
  await press("Verify");
  await until(async () => await verifiedAt() !== before, "it is verified");
});

test("the field knows which links of the page have no page, also while they are written", async () => {
  await guri.call("POST /wiki/pages", { name: "garden", text: "[[Lisbon trip]] [[winter plan#March|the plan]] [guide](https://example.com)" }, { person: "emilia" });
  await press("Garden");
  const missing = () => desktop.nodes().find(({ t }) => t === "note")?.missing ?? {};
  await writes();
  expect(missing()).toEqual({ "winter plan#March": "There is no page with this name. A click makes it" });
  await write(" [[pots]]");
  await until(() => "pots" in missing(), "the new link");
  await press("Cancel");
  await press("Lisbon trip");
});

test("the window holds what is read before the field is there, and puts it back after", async () => {
  await mode("Preview");
  const from = desktop.sent.length;
  await mode("Live preview");
  const said = desktop.sent.slice(from).flatMap((line) => line.hold ? "hold" : line.down ? "down" : line.part === "said" ? "tree" : []);
  expect(said.slice(said.indexOf("hold"), said.indexOf("down") + 1)).toEqual(["hold", "tree", "down"]);
});

test("a window without Rubric has Source and Preview, and its own field", async () => {
  await mode("Preview");
  const { SPEAKS } = await import("../../plugins/desktop/window.js");
  await desktop.hear({ ready: true, speaks: SPEAKS, rubric: false });
  await press("channel options");
  expect(desktop.nodes().some(({ label }) => label === "Live preview")).toBe(false);
  await press("Source");
  await key("ctrl+x");
  await key("enter");
  await until(() => focus() === "note");
  expect(desktop.nodes().find(({ key: name }) => name === "note")).toMatchObject({ t: "field", value: "theirs" });
  await write(" and [[lisb");
  await until(() => desktop.nodes().some(({ key: name }) => name === "fits 0"), "the page that fits");
  await key("enter");
  await saves();
  await sees("theirs and ");
  expect(guri.find("m.content ->> '$.text' = 'theirs and [[Lisbon trip]]'")).toHaveLength(1);
});

test("a page is deleted from its options, once it is asked, and the ones inside it go one level up", async () => {
  const id = guri.channelId("wiki/places to eat");
  await desktop.hear({ act: ["options", id, `row ${id}`, "left"] });
  await press("Delete");
  await sees("Its text and all its versions go, and cannot be brought back. The 2 pages inside it go one level up");
  await key("left");
  await key("enter");
  await until(() => !guri.exists("wiki/places to eat") && guri.exists("wiki/breakfast"));
  await sees("Breakfast");
});
