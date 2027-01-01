/** The shortcuts of the person in the window: they are the ones of keys.js, with what the person changed. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { findProgram } from "../../plugins/desktop/window.js";
import { createDesktop } from "../desktop.js";
import { addChats, createGateway, until } from "../setup.js";

const guri = createGateway();
const desktop = createDesktop(guri);
const { focus, hear, key, press, said, sees, shown, text, write } = desktop;
const ids = {};

const barKeys = (title) => said("menu").find((item) => item.title === title).keys;
const isOn = (name) => until(() => said("title") === name, `${name}, and it is ${said("title")}`);
const clear = () => desktop.state.window.write("draft", "");

beforeAll(async () => {
  for (const path of ["alpha", "beta", "sales"]) guri.create(path, "emilia");
  ids.mine = guri.dispatch({ channel: guri.channelId("beta"), author: "emilia", content: { text: "the first price" } }).id;
  ids.other = guri.dispatch({ channel: guri.channelId("beta"), author: "ana", content: { text: "it is **high**" } }).id;
  await desktop.open();
  await desktop.login();
  await press("#beta");
  await sees("the first price");
});
afterAll(() => desktop.stop());

test("the search opens from anywhere, also from the settings, and Escape goes back", async () => {
  await hear({ act: ["settings"] });
  await sees("How others see you here");
  await key("main+k");
  await until(() => focus() === "searched");
  expect(shown()).not.toContain("How others see you here");
  await key("escape");
  await until(() => focus() === "draft");
});

test("Alt and the arrows go to the next conversation, and the draft stays", async () => {
  await write("a draft");
  await key("alt+up");
  await isOn("#alpha");
  await key("alt+down");
  await isOn("#beta");
  await key("alt+shift+down");
  await sees("nothing else waits for you");
  expect(text("draft")).toBe("a draft");
  await clear();
});

test("the left sidebar is shown and hidden", async () => {
  const isSeen = () => desktop.nodes().some((node) => node.key === "left");
  await key("main+b");
  await until(() => !isSeen());
  await key("main+b");
  await until(isSeen);
});

test("? shows all the keys, which are found and pressed, and is a letter while something is written", async () => {
  await write("why");
  expect(await key("?")).toBe(false);
  await clear();
  await hear({ typed: "draft", text: "", before: 0, n: 99 });
  await key("?");
  await sees("Searches");
  for (const says of ["Anywhere", "Sidebars", "⌘K", "⌥↑"]) expect(shown().split("\n")).toContain(says);
  await key("main+b"); // the list has the keys
  expect(desktop.nodes().some((node) => node.key === "left")).toBe(true);
  await write("searches");
  await until(() => !shown().includes("Shows or hides"));
  await key("enter");
  await until(() => desktop.nodes().some((node) => node.label === "Search" && node.role === "dialog"));
  await key("escape");
});

test("Ctrl+X takes the arrows to the messages, to change one, copy it or go back", async () => {
  await key("ctrl+x");
  await until(() => desktop.nodes().some(({ ring }) => ring));
  expect(said("reveal")).toBe(`message ${ids.other}`);
  await key("c");
  expect(said("copy")).toBe("it is **high**");
  await key("ctrl+x");
  await key("up");
  expect(said("reveal")).toBe(`message ${ids.mine}`);
  await key("e");
  expect([focus(), text()]).toEqual(["edit", "the first price"]);
  await key("escape");
  await key("ctrl+x");
  await key("escape");
  await until(() => !desktop.nodes().some(({ ring }) => ring));
});

test("the field has no caret while the arrows are in the left sidebar", async () => {
  const away = () => desktop.nodes().find((node) => node.key === "draft").away;
  await key("left");
  await until(away);
  await key("escape");
  await until(() => !away());
});

test("/ in the sidebar goes to a channel by how its name starts, and is only written in the text", async () => {
  expect(await key("/")).toBe(false);
  await key("left");
  await key("/");
  await until(() => focus() === "find");
  await write("al");
  await key("enter");
  await isOn("#alpha");
  expect(text("draft")).toBe("");
  await press("#beta");
  await isOn("#beta");
});

test("Ctrl+O opens the options of the channel", async () => {
  await key("ctrl+o");
  await sees("Notify me of");
  await key("escape");
});

test("the options are opened from the list of the keys too", async () => {
  await hear({ typed: "draft", text: "", before: 0, n: 999 });
  await key("?");
  await until(() => focus() === "find");
  await write("shows the options");
  await key("enter");
  await sees("Notify me of");
  expect(said("focus")).toBe("");
  await key("escape");
});

test("only one is marked in the list to go to a place: the one that the mouse was over last, and Enter goes there", async () => {
  const marked = () => desktop.nodes().filter(({ key: name, fill, hover }) => /^word /.test(name) && (fill || hover)).map(({ label }) => label);
  await hear({ act: ["seek"] });
  await until(() => focus() === "find");
  const rows = desktop.nodes().filter(({ key: name }) => /^word /.test(name));
  await hear({ act: rows[2].near });
  expect(marked()).toEqual([rows[2].label]);
  await key("down");
  expect(marked()).toEqual([rows[3].label]);
  await key("escape");
});

test("what is selected is only copied with its keys: a whole message as it was written, and a part as it is seen", async () => {
  const path = `root/messages/message ${ids.other}/row/text`;
  await hear({ act: ["copy"], text: "it is high", texts: [{ path, text: "it is high", whole: true }] });
  await until(() => said("copy") === "it is **high**");
  await sees("copied");
  await hear({ act: ["copy"], text: "is hi", texts: [{ path, text: "is hi", whole: false }] });
  await until(() => said("copy") === "is hi");
  const after = `root/messages/exchange around message ${ids.mine}/around message ${ids.other}/message ${ids.other}/text`; // one that follows another of the same person
  await hear({ act: ["copy"], text: "it is high", texts: [{ path: after, text: "it is high", whole: true }] });
  await until(() => said("copy") === "it is **high**", () => said("copy"));
});

test.skipIf(!findProgram())("the program says what is selected when Cmd+C is pressed, and a letter is for the field", async () => {
  const window = createDesktop(guri, undefined, ["1300", "700"]);
  await window.open();
  await window.login();
  await window.press("#beta");
  await window.sees("it is high");
  const all = [(await window.ask({ tree: true })).tree];
  for (const node of all) all.push(...(node.children ?? []));
  const [x, y, w, h] = all.find(({ name }) => name === "it is high").bounds;
  await window.ask({ do: "drag", x: x + 1, y: y + h / 2, tox: x + w - 1, toy: y + h / 2 });
  expect(window.said("copy")).toBeUndefined();
  await window.ask({ do: "key", key: "main+c" });
  await until(() => window.said("copy") === "it is **high**", () => window.said("copy"));
  await window.ask({ do: "key", key: "x" });
  await window.ask({ do: "write", text: "yz" });
  await until(() => window.state.window.field("draft").text === "xyz", () => window.state.window.field("draft").text);
  await window.stop();
  window.close();
});

test("a shortcut is changed by pressing it, and the menu bar has it too", async () => {
  await hear({ act: ["settings"] });
  await press("section shortcuts");
  await press("⌘K: Searches");
  await sees("Press the keys…");
  expect(barKeys("Search")).toBe("");
  await key("a");
  await sees("a shortcut is a letter");
  await key("main+y");
  await sees("⌘Y");
  expect(guri.config.shortcuts.people.emilia).toEqual({ search: "main+y" });
  expect(barKeys("Search")).toBe("cmd+y");
  await press("⌘Y: Searches");
  await key("escape");
  await until(() => !shown().includes("Press the keys…"));
  await press("⌘Y: Searches");
  await key("backspace");
  await sees("⌘K");
  expect(guri.config.shortcuts).toBeUndefined();
});

test("another main key changes them all", async () => {
  await guri.call("PUT /keys", { name: "main", keys: "option" }, { person: "emilia" });
  await sees("⌥K");
  expect(barKeys("Left Sidebar")).toBe("alt+b");
  await key("escape");
  expect(await key("cmd+k")).toBe(false);
  await key("alt+k");
  await until(() => focus() === "searched");
});

test.skipIf(!findProgram())("the right sidebar over the conversation leaves the keys in the field", async () => {
  guri.join("@guri", "emilia");
  guri.channelId("guri/emilia/prices");
  addChats(guri, { "guri/emilia/prices": { agent: "guri", by: "emilia", state: "working", step: "", since: Date.now(), result: "" } });
  const narrow = createDesktop(guri, undefined, ["1000", "700"]);
  await narrow.open();
  await narrow.login();
  await narrow.press("#beta");
  await narrow.sees("the first price");
  await narrow.write("one");
  await narrow.press("Show the right sidebar");
  await narrow.write(" two");
  expect(narrow.state.window.field("draft").text).toBe("one two");
  const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
  const isBeside = async (label) => {
    const { tree } = await narrow.ask({ tree: true });
    const [one, hides] = [label, "Hide the right sidebar"].map((name) => all(tree).find((node) => node.name === name).bounds);
    expect(Math.abs(one[1] + one[3] / 2 - hides[1] - hides[3] / 2)).toBeLessThanOrEqual(2);
    expect(one[0] + one[2]).toBeLessThanOrEqual(hides[0]);
  };
  await isBeside("Whose work");
  await guri.call("PATCH /sidebars", { part: "channels", side: "right", before: null }, { person: "emilia" });
  await until(() => narrow.nodes().some(({ t, front, bare }) => t === "group" && front === "agents" && !bare));
  for (const label of ["Activity", "More of Activity"]) await isBeside(label);
  await guri.call("PATCH /sidebars", { part: "channels", side: "left", before: "direct" }, { person: "emilia" });
  await narrow.ask({ do: "click", key: "behind" });
  expect(narrow.nodes().some((node) => node.key === "behind")).toBe(false);
  narrow.stop();
  narrow.close();
});

test.skipIf(!findProgram())("the mouse drags the agents, and only a click chooses one", async () => {
  guri.join("@guri", "emilia");
  guri.channelId("guri/emilia/many");
  for (let i = 0; i < 12; i++) guri.saveAgent({ name: `agent-${i}`, model: "sonnet", password: null });
  const wide = createDesktop(guri, undefined, ["1300", "700"]);
  const chosen = () => wide.nodes().find((node) => node.key?.startsWith("agent ") && node.checked).key;
  await wide.open();
  await wide.login();
  await until(() => wide.nodes().some((node) => node.key === "agent agent-9"));
  const click = () => wide.ask({ do: "click", key: "agent agent-7" });
  await click(); // it is further than the edge
  for (let times = 0; times < 2; times++) {
    await wide.ask({ do: "drag", x: 1250, y: 26, tox: 1090, toy: 26 });
    for (let i = 0; i < 4; i++) await wide.ask({}); // it goes on a little
  }
  expect(chosen()).toBe("agent all");
  await click();
  await until(() => chosen() === "agent agent-7");
  wide.stop();
  wide.close();
});
