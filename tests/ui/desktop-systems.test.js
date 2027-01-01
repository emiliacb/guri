/** The main key of the window is the one of its system: ⌘ on a Mac, and Ctrl in Linux and Windows. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { findProgram } from "../../plugins/desktop/window.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const MAIN = process.platform === "darwin" ? "cmd" : "ctrl";
for (const path of ["alpha", "beta"]) guri.create(path, "emilia");
const mine = guri.dispatch({ channel: guri.channelId("beta"), author: "emilia", content: { text: "the price" } }).id;
guri.dispatch({ channel: guri.channelId("beta"), author: "emilia", content: { text: "it is **high**" } });

async function open(main, args) {
  const desktop = Object.assign(createDesktop(guri, undefined, args), { main });
  await desktop.open();
  await desktop.login();
  await desktop.press("#beta");
  await desktop.sees("the price");
  return desktop;
}

describe.each([["cmd", "⌘K", "⌥↑"], ["ctrl", "Ctrl+K", "Alt+↑"]])("a window where the main key is %s", (main, search, above) => {
  let desktop;
  const other = main === "cmd" ? "ctrl" : "cmd";
  const taken = () => Object.keys(desktop.said("keys"));
  beforeAll(async () => { desktop = await open(main); });
  afterAll(() => desktop.stop());

  test("has its shortcuts with that key, and the ones of the workspaces", async () => {
    expect(taken()).toEqual(expect.arrayContaining(["k", "g", "b", "shift+a", "1", "9"].map((key) => `${main}+${key}`)));
    expect(taken()).not.toContain(`${other}+k`);
    await desktop.key(`${main}+k`);
    await until(() => desktop.focus() === "searched");
    await desktop.key("escape");
  });

  test("says them as its system does, also in the list of all the keys and in the menu bar", async () => {
    await desktop.sees(search);
    expect(desktop.said("menu").find(({ title }) => title === "New Channel").keys).toBe(`${main}+n`);
    await desktop.key("?");
    await desktop.sees("Searches");
    const lines = desktop.shown().split("\n");
    for (const says of [search, above, main === "cmd" ? "⌘Enter" : "Ctrl+Enter"]) expect(lines).toContain(says);
    if (main === "ctrl") expect(desktop.shown()).not.toMatch(/[⌘⌥⌃⇧]/);
    await desktop.key("escape");
  });

  test("saves with it a message that is changed", async () => {
    await desktop.hear({ act: ["edit", "start", mine] });
    await desktop.write("!");
    await desktop.key(`${other}+enter`);
    expect(desktop.focus()).toBe("edit");
    await desktop.key(`${main}+enter`);
    await until(() => desktop.focus() === "draft");
  });

  test("leaves the main key that the person chose", async () => {
    await guri.call("PUT /keys", { name: "main", keys: "option" }, { person: "emilia" });
    await desktop.sees(main === "cmd" ? "⌥K" : "Alt+K");
    expect(taken()).toContain("alt+k");
    expect(taken()).not.toContain(`${main}+k`);
    await guri.call("PUT /keys", { name: "main" }, { person: "emilia" });
    await desktop.sees(search);
  });
});

describe.skipIf(!findProgram())("the program", () => {
  let desktop;
  const draft = () => desktop.window().field("draft").text;
  const press = (key) => desktop.ask({ do: "key", key });
  const isSeen = () => desktop.nodes().some(({ key }) => key === "left");
  beforeAll(async () => { desktop = await open(MAIN, ["1300", "700"]); });
  afterAll(() => {
    desktop.stop();
    desktop.close();
  });

  test("has the main key of its system, and each shortcut works with it", async () => {
    expect(desktop.window().main).toBe(MAIN);
    await press(`${MAIN}+b`);
    await until(() => !isSeen());
    await press(`${MAIN}+b`);
    await until(isSeen);
    await press(`${MAIN}+k`);
    await until(() => desktop.focus() === "searched");
    await press("escape");
    await until(() => desktop.focus() === "draft");
    await press("ctrl+o");
    await desktop.sees("Notify me of");
    await press("escape");
    await press(`${MAIN}+g`);
    await desktop.isHome();
    await desktop.press("#beta");
    await desktop.sees("it is high");
  });

  test("copies, cuts, pastes, undoes and selects all in the field", async () => {
    await desktop.write("one two");
    const isWritten = (text) => until(async () => await desktop.ask({}) && draft() === text, draft); // what is pasted comes in the next frame
    for (const [keys, text] of [["ax", ""], ["v", "one two"], ["acv", "one two"], ["v", "one twoone two"], ["z", "one two"]]) {
      for (const key of keys) await press(`${MAIN}+${key}`);
      await isWritten(text);
    }
    await press(`${MAIN}+shift+z`);
    await isWritten("one twoone two");
    for (const key of [`${MAIN}+a`, "backspace"]) await press(key);
    await isWritten("");
  });

  test("Ctrl+X without anything selected chooses a message", async () => {
    await press("ctrl+x");
    await until(() => desktop.nodes().some(({ ring }) => ring));
    await press("escape");
    await until(() => !desktop.nodes().some(({ ring }) => ring));
  });

  test("Ctrl+X chooses a message too while the keys are not in the field, whatever is selected there", async () => {
    await desktop.write("a draft");
    await press(`${MAIN}+a`);
    const all = [(await desktop.ask({ tree: true })).tree];
    for (const node of all) all.push(...(node.children ?? []));
    const [x, y, w, h] = all.find(({ name }) => name === "it is high").bounds;
    await desktop.ask({ do: "drag", x: x + 1, y: y + h / 2, tox: x + w - 1, toy: y + h / 2 });
    await press("ctrl+x");
    await until(() => desktop.nodes().some(({ ring }) => ring));
    expect(draft()).toBe("a draft");
    await press("escape");
    await desktop.hear({ act: ["focus", "draft"] });
    for (const key of [`${MAIN}+a`, "backspace"]) await press(key);
    await until(() => draft() === "", draft);
  });

  test("saves a message that is changed with Enter and the main key", async () => {
    await desktop.hear({ act: ["edit", "start", mine] });
    await desktop.write("?");
    await press(`${MAIN}+enter`);
    await until(() => desktop.focus() === "draft");
    await until(() => guri.find("m.content ->> '$.text' LIKE 'the price%?'").length);
  });

  test.skipIf(MAIN === "cmd")("the Super key is another one, which can be chosen, and writes nothing", async () => {
    await press("cmd+k");
    expect([draft(), desktop.focus()]).toEqual(["", "draft"]);
    await guri.call("PUT /keys", { name: "main", keys: "cmd" }, { person: "emilia" });
    await desktop.sees("Cmd+K");
    await press("cmd+k");
    await until(() => desktop.focus() === "searched");
  });
});
