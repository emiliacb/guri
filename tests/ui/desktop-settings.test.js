import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { PARTS, PRESETS, paletteOf } from "../../src/palette.js";
import { placeOf, shadeAt, stepIn } from "../../src/shades.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const desktop = createDesktop(guri);
const { key, press, said, sees, shown, write } = desktop;

beforeAll(async () => {
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  await desktop.open();
  await desktop.login();
  await desktop.isHome();
});
afterAll(() => desktop.stop());

test("they open from the button beside the person, and Escape goes back", async () => {
  await press("Settings");
  await sees("How others see you here");
  expect(shown()).toContain("This guri");
  await key("escape");
  await desktop.isHome();
});

test("the arrows go to the next section", async () => {
  await desktop.hear({ act: ["settings"] });
  await key("down");
  await sees("What you connect to guri");
  await press("section profile");
  await sees("How others see you here");
});

test("the open sessions are a view under the profile, and Escape goes back to it", async () => {
  await press("See all: Open sessions");
  await sees("this one");
  await key("escape");
  await sees("How others see you here");
});

test("one shortcut of a row with two is changed, and the rest is folded", async () => {
  await press("section shortcuts");
  await sees("Used most");
  expect(shown()).not.toContain("that waits for you");
  await press("More shortcuts");
  await sees("that waits for you");
  const below = () => desktop.nodes().filter(({ label }) => label?.endsWith("above or below"))[1];
  await desktop.hear({ act: below().do });
  await sees("Press the new one");
  await key("alt+y");
  await until(() => guri.config.shortcuts?.people.emilia?.below === "alt+y");
  await press("Go back: Go back to the usual ones");
  await press("save");
  await until(() => !guri.config.shortcuts);
  await press("section profile");
});

test("a long text is written in its place", async () => {
  await press("Edit: About you");
  expect(desktop.focus()).toBe("long text");
  await write("I make pages");
  await press("save the change");
  await until(() => guri.agent("emilia").profile === "I make pages");
  await sees("I make pages");
});

test("a color is chosen with a dot, or in a surface that shows it on the little animal", async () => {
  const dot = desktop.nodes().find(({ key: name }) => name?.startsWith("dot "));
  await press(dot.key);
  await until(() => guri.agent("emilia").color === dot.fill);
  const at = () => desktop.nodes().find(({ key: name }) => name === "shade surface")?.label;
  const animals = () => desktop.nodes().filter(({ name }) => name?.startsWith("critter")).map(({ name }) => name.split(" ")[1]);
  await press("Another: Color");
  expect(at()).toBe(`Color: ${shadeAt(placeOf(dot.fill))}`);
  const node = (is) => desktop.nodes().find(is);
  expect(node(({ behind }) => behind).behind).toBe(node(({ key: name }) => name === "shades").over.key); // or what is behind takes the mouse
  await desktop.hear({ act: ["shade"], step: "down", at: [1, 0.5] });
  expect(node(({ pin, w }) => pin && w === 20).pin[3]).toBe(228); // at the right: both ends are the same red
  for (const [step, x] of [["down", 0.1], ["move", 0.75], ["up", 0.75]]) await desktop.hear({ act: ["shade"], step, at: [x, 0.5] });
  expect([at(), animals().includes(shadeAt([0.75, 0.5]))]).toEqual([`Color: ${shadeAt([0.75, 0.5])}`, true]);
  await key("escape");
  expect([at(), guri.agent("emilia").color]).toEqual([undefined, dot.fill]); // it stays as it was
  await sees("How others see you here");
  await press("Another: Color");
  await desktop.hear({ act: ["shade"], step: "down", at: [0.25, 0.5] });
  await key("right");
  await key("up");
  await key("enter");
  const next = shadeAt(stepIn(stepIn([0.25, 0.52], "right"), "up"));
  await until(() => guri.agent("emilia").color === next);
  expect(at()).toBeUndefined();
});

test("a gear opens the view of a plugin, which is in the menu while it is on", async () => {
  await press("section plugins");
  await press("Options: Wiki");
  await sees("Open pages in");
  await key("escape");
  await sees("What guri has besides its core");
  await press("section plugins/wiki");
  await sees("Open pages in");
  expect(desktop.nodes().some(({ label }) => label === "Back to Plugins")).toBe(false);
  await press("section plugins");
  const has = (name) => desktop.nodes().some(({ key: one }) => one === name);
  await press("Wiki: Wiki");
  await until(() => !has("section plugins/wiki") && !has("gear plugins/wiki"));
  await press("Wiki: Wiki");
  await until(() => has("section plugins/wiki") && has("gear plugins/wiki"));
  expect([has("section plugins/sentry"), has("gear plugins/sentry")]).toEqual([false, true]); // it is off, and has options
  await press("section profile");
});

test("what is wrong is said in the dialog, which stays open", async () => {
  await press("Change: Password");
  await write("not mine");
  await key("enter");
  await write("a new password");
  await key("enter");
  await write("another password");
  await key("enter");
  await sees("They are not the same");
  expect([desktop.said("select"), desktop.focus()]).toEqual(["form 2", "form 2"]);
  await press("cancel");
  await until(() => !shown().includes("They are not the same"));
});

test("what is missing in a form is chosen, and not what comes before it", async () => {
  await press("Change: Password");
  await write("not mine");
  await press("save");
  await sees("Write this first: The new password");
  expect([desktop.said("select"), desktop.focus()]).toEqual(["form 1", "form 1"]);
  await press("cancel");
});

test("what is written while a form waits is not lost, and its answer does not touch another one", async () => {
  const { verify } = guri.sessions;
  let answer;
  guri.sessions.verify = () => new Promise((_, fail) => { answer = () => fail(new Error("that is not it")); });
  const send = async () => {
    answer = undefined;
    await press("Change: Password");
    for (const text of ["not mine", "a new password", "a new password"]) {
      await write(text);
      await key("enter");
    }
    await until(() => answer);
  };
  try {
    await send();
    await write(" and more");
    const before = desktop.sent.length;
    answer();
    await sees("that is not it");
    expect(desktop.text("form 2")).toBe("a new password and more");
    expect(desktop.sent.slice(before).filter((line) => line.select || line.focus)).toEqual([]);
    await press("cancel");

    await send();
    await press("cancel");
    await press("Change: Password");
    await write("another");
    const after = desktop.sent.length;
    answer();
    await Bun.sleep(100);
    expect(desktop.sent.slice(after).filter((line) => line.select || line.focus)).toEqual([]);
    expect(shown()).not.toContain("that is not it");
    await press("cancel");
  } finally {
    guri.sessions.verify = verify;
  }
});

test("an agent has a view of its own under the team, with its picture and how it works", async () => {
  await press("section team");
  await sees("People");
  await press("helper");
  await sees("How it works");
  await press("Edit: Profile");
  await write("It helps");
  await key("main+enter");
  await until(() => guri.agent("helper").profile === "It helps");
  await press("Change: Picture");
  expect(said("pick").do).toEqual(["picture", "helper"]);
  desktop.image = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  await desktop.hear({ act: said("pick").do, files: ["/a/face.png"] });
  await until(() => guri.agent("helper").picture);
  await sees("Remove");
  await press("Remove: Picture");
  await until(() => !guri.agent("helper").picture);
  await key("escape");
  await sees("Invite somebody");
});

test("an invitation says what the role that is chosen can do, and gives a link to copy", async () => {
  await press("section team");
  await press("Invite: Invite somebody");
  await sees("Invite only who you trust");
  await press("Their role");
  await press("Guest");
  await sees("Only talks in the channels where you add them");
  expect(shown()).not.toContain("Invite only who you trust");
  await press("save");
  await until(() => shown().includes("/#"), () => shown());
  expect(shown()).toContain("For somebody new, as guest, once and for a day. They");
  await press("copy the command");
  expect(said("copy")).toContain("/#");
  const link = desktop.nodes().find(({ runs }) => runs?.[0].do?.[0] === "open").runs[0];
  expect([link.s, link.do[1]]).toEqual([said("copy"), said("copy")]);
  await press("cancel");
});

test("a short one is always a field, with a way to save it once it changes", async () => {
  await press("section advanced");
  await sees("Longest command");
  const seconds = () => desktop.nodes().find(({ t, label }) => t === "field" && label === "Longest command");
  const canSave = () => desktop.nodes().some(({ key: name }) => name?.startsWith("save "));
  expect(canSave()).toBe(false);
  await desktop.hear({ typed: seconds().key, text: "nothing", before: 7, n: 1 });
  expect(canSave()).toBe(true);
  await desktop.hear({ act: seconds().submit });
  await until(() => desktop.nodes().some(({ role, s }) => role === "status" && s));
  await desktop.hear({ typed: seconds().key, text: "30", before: 2, n: 2 });
  await desktop.hear({ act: seconds().submit });
  await until(() => seconds().value === "30");
  expect(canSave()).toBe(false);
});

test("the colors are three, seen in the whole window before they are saved, and there when it opens again", async () => {
  const seen = () => desktop.sent.findLast(({ theme }) => theme)?.theme;
  const now = () => guri.config.colors?.emilia;
  const at = () => desktop.nodes().find(({ key: name }) => name === "shade surface");
  await press("section colors");
  await until(() => Bun.deepEquals(seen(), paletteOf()));
  await press("look Plum");
  await until(() => now());
  const { colors: plum } = PRESETS.find(({ title }) => title === "Plum");
  await until(() => Bun.deepEquals([now(), seen()], [plum, paletteOf(plum)]));

  let mine = plum;
  for (const [i, { name, title }] of PARTS.entries()) {
    const color = shadeAt([0.2 + i / 5, 0.5]);
    await press(title);
    await desktop.hear({ act: ["shade"], step: "down", at: [0.2 + i / 5, 0.5] });
    await until(() => Bun.deepEquals([now(), seen()], [mine, paletteOf({ ...mine, [name]: color })]));
    await key("escape");
    await until(() => !at() && Bun.deepEquals(seen(), paletteOf(mine))); // it stays as it was
    await press(title);
    await desktop.hear({ act: ["shade"], step: "down", at: [0.2 + i / 5, 0.5] });
    await press("save the color");
    mine = { ...mine, [name]: color };
    await until(() => now()[name] === color && Bun.deepEquals(seen(), paletteOf(mine)));
  }
  desktop.stop();
  desktop.state = {};
  desktop.sent.length = 0;
  await desktop.open();
  await desktop.login();
  await until(() => Bun.deepEquals(seen(), paletteOf(mine)));
  await press("Settings");
  await sees("How others see you here");
});

test("a notification does not lose what is being written, and a session that is closed does not leave it", async () => {
  await press("section profile");
  await press("Edit: About you");
  await write(" and more");
  await desktop.hear({ act: ["told", guri.channelId("@guri")] });
  await sees("Save what you wrote here");
  expect([desktop.text("long text").endsWith(" and more"), desktop.app.state.channel]).toEqual([true, null]);
  desktop.app.quit();
  await sees("Log in to guri");
  expect(desktop.text("long text")).toBe("");
});
