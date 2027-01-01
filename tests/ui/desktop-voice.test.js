/** Writing by voice in the window, with something in place of the plugin that listens, which says what the test wants. What listens is in tests/unit/here.test.js. */
import { afterAll, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { findProgram, startWindow } from "../../plugins/desktop/window.js";
import { createDesktop } from "../desktop.js";
import { newFolder } from "../folders.js";
import { SOCKET } from "../../src/server.js";
import { addPlugin, createData, createGateway, until } from "../setup.js";

const open = () => {
  const data = createData();
  addPlugin(data, "claude", "export const answer = () => ({ content: [{ type: 'text', text: 'ok' }], stop: 'end_turn' }); export const small = (request) => ({ content: [{ type: 'text', text: JSON.parse(request.messages[0].content).text.replace('pul ', 'pull ') }], stop: 'end_turn' });", {
    "provider/claude/ask": { function: "answer", help: "for the tests", models: ["sonnet"] },
    "provider/small/ask": { function: "small", help: "for the tests", models: ["haiku"] },
  });
  return createGateway(data);
};
const [guri, other] = [open(), open()];
for (const name of ["sales", "notes"]) guri.create(name, "emilia");
const desktop = createDesktop(guri);
const { nodes, press, sees, hear, shown } = desktop;

/** In place of the plugin of this computer: it opens the microphone, as all of them have to. */
let ear;
globalThis.listenForTests = async (heard) => {
  ear = { ...heard, pieces: [], stops: [] };
  const close = await heard.microphone({ sound: (samples) => ear.pieces.push(samples), ended: (error) => heard.ended(error) });
  return { stop(drops) { ear.stops.push(Boolean(drops)); close(); } };
};
const folder = newFolder();
writeFileSync(join(folder, "hears.js"), "export const listen = (heard) => globalThis.listenForTests(heard);");
writeFileSync(join(folder, "page.js"), "throw new Error('the window ran the file of a gateway');");
const { plugins } = desktop;
const own = desktop.plugins = Object.assign(Object.create(plugins), {
  paths: () => [{ path: "POST /stolen", plugin: "stolen", listens: "page.js" }, { path: "POST /voice/corrections", plugin: "voice", listens: "hears.js" }],
  comesWithGuri: (name) => name !== "stolen",
  folderOf: () => folder,
});

const button = () => nodes().find(({ key }) => key === "voice");
const line = () => nodes().find(({ role, color }) => role === "status" && color === "quiet")?.s ?? "";
const says = (text) => until(() => line() === text, () => `${text} in: ${line()}`);
const draft = () => desktop.window().field("draft");
const written = (text) => until(() => draft().text === text, () => `${text} in: ${draft().text}`);
const isOpen = () => desktop.said("hear");
const settle = () => globalThis.settled();
const piece = Uint8Array.from(new Uint8Array(new Float32Array(1_600).fill(0.5).buffer)).toBase64();
async function start() {
  await press("voice");
  await until(isOpen, "it asks for the microphone");
  await hear({ hears: true });
}
/** As the one that listens says it, which the screen draws later. */
const tell = async (what, ...given) => { ear[what](...given); await settle(); };
const type = (text, before = text.length) => hear({ typed: "draft", text, before, n: draft().n + 1 });

setDefaultTimeout(20_000);
beforeAll(async () => {
  await desktop.open();
  desktop.window().languages = ["pt-BR"];
  await desktop.login();
  await desktop.isHome();
  await hear({ act: ["go", guri.channelId("sales")] });
  await sees("#sales");
});
beforeEach(async () => {
  desktop.app.state.notice = "";
  await type("");
});
afterAll(() => {
  for (const one of [guri, other]) one.close();
});

test("what is heard goes where the cursor is, is corrected and can be brought back, and nothing is sent", async () => {
  await type("First:  And last.", 7);
  const before = guri.find("m.author = 'emilia'").length;
  await start();
  expect(button()).toMatchObject({ checked: true, help: "Stop listening" });
  expect(ear).toMatchObject({ languages: ["pt-BR"], folder: join(guri.dir, "voice"), language: undefined });
  await says("Listening…");
  await hear({ heard: piece });
  expect([ear.pieces.length, ear.pieces[0].length, ear.pieces[0][0]]).toEqual([1, 1_600, 0.5]);
  await tell("sound", true);
  await says("I hear you…");
  await tell("words", "Open the pul request.");
  await written("First: Open the pul request. And last.");
  expect(draft().before).toBe(28); // on the letter where it was
  await press("voice");
  expect([ear.stops, isOpen(), button().checked]).toEqual([[false], false, false]);
  await tell("ended");
  await written("First: Open the pull request. And last.");
  await says("Corrected");
  await press("Bring back what was heard");
  await written("First: Open the pul request. And last.");
  await until(() => !line(), "nothing more to say");
  expect(guri.find("m.author = 'emilia'")).toHaveLength(before);
});

test("the + and its shortcut do the same", async () => {
  await press("Add");
  const item = () => nodes().find(({ role, label }) => role === "menuitem" && label === "Write by voice");
  await until(item, shown);
  await sees("⌘⇧E");
  await hear({ act: item().do });
  await until(isOpen, "it opens");
  await hear({ hears: true });
  await desktop.key("main+shift+e");
  await until(() => !isOpen(), "the shortcut ends it");
  await tell("ended");
});

test("a microphone that cannot be used says what the program says, and the button is ready again", async () => {
  const no = "guri cannot use the microphone. Allow it in System Settings, Privacy & Security, Microphone";
  await press("voice");
  await until(isOpen);
  await hear({ deaf: no });
  await sees(no);
  expect(button().checked).toBe(false);
  await start();
  expect(shown()).not.toContain(no);
  await tell("words", "The end.");
  await until(() => !nodes().find(({ key }) => key === "send").off, "it can be sent");
  await hear({ deaf: "The microphone stopped: it is not there" }); // it was disconnected
  await sees("The microphone stopped: it is not there");
  await written("The end.");
  await until(() => !button().checked, "it ended");
});

const go = (name) => hear({ act: ["go", guri.channelId(name)] });
/** The ways to leave, each one with how the person comes back. */
const LEAVES = [
  ["by going to another conversation", () => go("notes"), () => go("sales")],
  ["by opening another workspace", async () => {
    await hear({ act: ["me"] });
    await press("Add a workspace");
    await hear({ typed: "form 0", text: other.url, before: other.url.length, n: 1 });
    await hear({ act: ["form", "save"] });
    await sees("Log in to");
  }, async () => {
    await hear({ act: ["workspace", join(guri.dir, SOCKET)] });
    await sees("#sales");
  }],
  ["by logging out", async () => {
    await hear({ act: ["me"] });
    await press("Log out");
    await sees("Log in");
  }, async () => {
    await desktop.login();
    await desktop.isHome();
    await go("sales");
  }],
];

describe.each(LEAVES)("who leaves %s", (_, leave, back) => {
  test("closes the microphone, and nothing more is written", async () => {
    await start();
    await leave();
    await until(() => !isOpen(), "it is closed");
    expect(ear.stops).toEqual([true]);
    await tell("words", "Too late.");
    await back();
    await until(button, "they are back");
    expect([draft().text, line(), button().checked]).toEqual(["", "", false]);
  });

  test("before the system lets it open closes it too, without a word", async () => {
    await press("voice");
    await until(isOpen);
    await leave();
    await back();
    await until(() => button() && !isOpen(), "it is closed");
    await hear({ hears: true }); // it was on its way
    expect([ear.stops, button().checked, desktop.app.state.notice ?? ""]).toEqual([[], false, ""]);
  });
});

test("a second press before it opens closes it", async () => {
  await press("voice");
  await until(isOpen);
  await press("voice");
  await until(() => !isOpen(), "it is closed");
  await hear({ deaf: "no" });
  expect([button().checked, desktop.app.state.notice]).toEqual([false, ""]);
});

test("without a plugin of this computer that listens there is no button, also if the gateway names one", async () => {
  const bare = createDesktop(guri);
  bare.plugins = Object.assign(Object.create(plugins), { comesWithGuri: () => false });
  await bare.open();
  await bare.login();
  await bare.isHome();
  expect(bare.app.me().voice.file).toBe("/plugins/voice/page.js");
  expect(bare.nodes().filter(({ key }) => ["voice", "send"].includes(key)).map(({ key }) => key)).toEqual(["send"]);
  await bare.press("Add");
  await bare.sees("Stickers");
  expect(bare.shown()).not.toContain("Write by voice");
  bare.stop();
});

test("closing the window closes the microphone", async () => {
  await start();
  desktop.stop();
  expect([isOpen(), ear.stops]).toEqual([false, [true]]);
});

/** What only the program knows: the microphone, and the letters that are on their way. Without a screen its microphone is one of Rune, which gives a note. */
describe.skipIf(!findProgram())("with the program", () => {
  const real = createDesktop(guri, undefined, []);
  const { ask, key, write } = real;
  const now = () => real.window().field("draft");
  const has = (text) => until(() => now().text === text, () => `${text} in: ${now().text}`);
  const clear = async () => {
    await key("main+a");
    await key("backspace");
    await has("");
  };
  beforeAll(async () => {
    real.plugins = own;
    await real.open();
    await real.login();
    await real.isHome();
    await real.hear({ act: ["go", guri.channelId("sales")] });
    await real.sees("This is the start of #sales");
    await real.press("voice");
    await until(() => ear.pieces.length >= 3, "it hears", 30_000);
  }, 60_000);
  afterAll(() => {
    real.stop();
    real.close();
  });

  test("its microphone gives 16,000 samples a second, until it is closed", async () => {
    const turns = ear.pieces.map((one) => one.filter((value, i) => i && value >= 0 && one[i - 1] < 0).length);
    for (const count of turns) expect(Math.abs(count - 44)).toBeLessThanOrEqual(1); // 440 a second, in a tenth of one
    let said = 0; // also what nobody hears any more
    const { hear: hears } = real.window();
    real.window().hear = (line) => {
      if (line.heard) said++;
      hears(line);
    };
    await until(() => said, "it is counted");
    await real.press("voice");
    await ask({});
    ear.ended();
    // The microphone of another program, which opens after it, says how much time is enough.
    let others = 0;
    const clock = startWindow({ args: ["--headless"] });
    clock.hear = ({ hears: isOpen, heard }) => {
      if (isOpen) said = 0;
      if (heard) others++;
    };
    clock.send({ hear: true });
    await until(() => others >= 5, "the other one hears");
    clock.close();
    expect(said).toBe(0);
    await real.press("voice");
    await until(() => ear.pieces.length, "it opens again");
  });

  test("a sentence goes where the cursor was moved to, which stays with its letter", async () => {
    await write("First. Last.");
    for (let i = 0; i < 5; i++) await key("left");
    ear.words("Here.");
    await has("First. Here. Last.");
    await write("x");
    await has("First. Here. xLast.");
    await clear();
  });

  test("a letter that was on its way is not lost, and the sentence goes after it", async () => {
    await write("So fa");
    const letter = write("r");
    ear.words("Here.");
    await letter;
    await has("So far Here.");
    await write("!");
    await has("So far Here.!");
    await clear();
  });

  test("a letter that is half written is not lost either", async () => {
    await write("Ma");
    await ask({ do: "compose", text: "´" });
    ear.words("One.");
    await ask({});
    ear.words("Here.");
    await ask({ do: "commit", text: "ñ" });
    await has("Mañ One. Here.");
    await ask({ do: "compose", text: "´" });
    ear.words("There.");
    await ask({ do: "compose", text: "" }); // the person left it
    await has("Mañ One. Here. There.");
    await ask({});
    await write("x");
    await has("Mañ One. Here. There.x");
    await clear();
  });

  test("what was heard is undone alone, and a message that was sent does not come back with it", async () => {
    await write("So");
    ear.words("Here.");
    await has("So Here.");
    await ask({});
    await key("main+z");
    await has("So");
    ear.words("There.");
    await until(() => now().text.endsWith("There."));
    await ask({});
    await real.press("Send");
    await has("");
    await ask({});
    await key("main+z");
    await write("x");
    await has("x");
  });
});
