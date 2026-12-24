import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MARKDOWN, WORDS } from "../markdown.js";
import { PASSWORD, ROOT, createGateway, provider, until } from "../setup.js";

const [UP, RIGHT, LEFT] = ["A", "C", "D"].map((letter) => `\x1b[${letter}`);
const ESCAPE = "\x1b";
const guri = createGateway();
const code = mkdtempSync(join(tmpdir(), "guri-test-")); // a copy, because a test changes it
const copied = join(code, "copied"); // instead of the clipboard of who runs this
const rows = new Map(); // what each one shows, by number
const decoder = new TextDecoder(); // only one: a character can arrive in two parts
let output = "";
let screen;

const plain = (text) => text.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "");
const shown = () => [...rows].sort(([a], [b]) => a - b).map(([, row]) => plain(row)).join("\n");
const chosen = () => [...rows.values()].flatMap((row) => [...row.matchAll(/\x1b\[7m ([^\x1b]*)/g)].map((match) => match[1].trim())).join();
const sees = (text) => until(() => shown().includes(text), `${text} in:\n${shown()}`);
const chooses = (text) => until(() => chosen().includes(text), `${text} chosen, and not ${chosen()}, in:\n${shown()}`);

/** tui draws whole rows: it goes to the start of one, cleans it and writes it. */
function read(data) {
  output += decoder.decode(data, { stream: true });
  for (const [, row, text] of output.matchAll(/\x1b\[(\d+);1H\x1b\[0m\x1b\[2K(.*?)(?=\x1b\[\d+;\d+H|$)/gs)) rows.set(Number(row), text);
}

async function press(...keys) {
  for (const key of keys) {
    screen.terminal.write(key);
    await Bun.sleep(120); // an Escape and what follows would be one key
  }
}

beforeAll(async () => {
  for (const folder of ["src", "plugins", "skills"]) cpSync(join(ROOT, folder), join(code, folder), { recursive: true });
  writeFileSync(join(code, "pbcopy"), `#!/bin/sh\ncat > '${copied}'\n`, { mode: 0o755 });
  for (const path of ["terminal/trip", "terminal/trip/hotel", "sales"]) guri.create(path, "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  guri.config.channels["/"].bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  screen = Bun.spawn([process.execPath, join(code, "src", "main.js"), "tui", "--dir", guri.dir], { terminal: { cols: 130, rows: 24, data: (_, data) => read(data) }, env: { ...process.env, PATH: `${code}:${process.env.PATH}`, TERM: "xterm-256color" } });
  await until(() => plain(output).includes("Username"));
  await press("emilia\r");
  await until(() => plain(output).includes("Password"));
  await press(`${PASSWORD}\r`);
  await sees("#sales");
});

test("it starts without a channel, and a message has nowhere to go", async () => {
  await sees("No channel is open");
  await press("hello\r");
  await sees("go to a channel first");
  await sees("hello");
  await press("\x05\x15", "#terminal\r");
  await until(() => !shown().includes("No channel is open"));
});
afterAll(() => screen.kill());

test("it sends a message and shows the answer", async () => {
  provider.answers = ["the answer"];
  await press("@guri a question\r");
  await sees("the answer");
});

test("the left arrow opens the channels, the right one the private conversations, and Escape goes back", async () => {
  await press(LEFT);
  await chooses("#terminal");
  await press(RIGHT);
  await chooses("trip");
  await press(LEFT);
  await chooses("#terminal");
  await press(ESCAPE, RIGHT);
  await chooses("@guri");
  await press(ESCAPE, "text");
  await until(() => !chosen());
  await sees("text");
  await press("\x15");
});

test("the conversation on the screen is open in the sidebar, with what it has inside", async () => {
  const listed = () => shown().split("\n").map((row) => row.split("│")[0].trimEnd()).join("\n");
  await until(() => /#terminal +›?\s*\n +trip/.test(listed()), "trip below #terminal");
  await press("#sales\r");
  await until(() => !listed().includes("trip"), "#terminal is closed");
  await press("#terminal/trip\r");
  await until(() => / {3}trip[^]*\n {5}hotel/.test(listed()), "hotel below trip");
  await press(LEFT);
  await chooses("trip");
  await press(LEFT);
  await chooses("#terminal");
  await press("\r");
  await until(() => !listed().includes("hotel"), "trip is closed");
});

test("two Backspaces with nothing written leave the channel, and holding it down does not", async () => {
  await press("abc");
  for (let i = 0; i < 9; i++) { screen.terminal.write("\x7f"); await Bun.sleep(30); }
  await Bun.sleep(300);
  expect(shown()).not.toContain("No channel is open");
  await press("a", "\x7f", "\x7f");
  await Bun.sleep(200);
  expect(shown()).not.toContain("No channel is open");
  await press("x", "\x7f");
  for (let i = 0; i < 2; i++) { await Bun.sleep(150); await press("\x7f"); }
  await sees("No channel is open");
  await press("#terminal\r");
  await until(() => !shown().includes("No channel is open"));
});

test("the key of a status gives it to a channel, and the master key moves it", async () => {
  guri.editStatus("todo", {});
  guri.editStatus("doing", { key: "d" });
  const status = () => guri.channelRows().find(({ path }) => path === "sales").status;
  await press(LEFT, UP);
  await chooses("#sales");
  await press("d");
  await until(() => status() === "doing");
  await sees("▾ doing");
  expect(shown()).not.toContain("todo"); // it has no channels
  await press("m", UP, "m");
  await until(() => status() === undefined);
  await press("d");
  await until(() => status() === "doing");
  await press(ESCAPE);
});

test("a channel is under working while a bot answers in it", async () => {
  const listed = () => shown().split("\n").map((row) => row.split("│")[0].replace("›", "").trim()).join();
  provider.answers = [[["bash", { command: "sleep 1" }]], "slow answer"];
  await press("@guri slow\r");
  await until(() => /▾ doing[^]*▾ working\s+• 1/.test(listed()), `working in ${listed()}`);
  await sees("slow answer");
  await until(() => !listed().includes("working"));
  expect(() => guri.editChannel(1, { status: "working" })).toThrow("only while");
  expect(() => guri.editStatus("working", { remove: true })).toThrow("always there");
});

test("a folded status goes to the end of the column", async () => {
  const last = () => shown().split("\n").at(-1);
  expect(last()).not.toContain("doing");
  guri.editStatus("doing", { collapsed: true });
  await until(() => last().includes("▸ doing"));
  await press("#sales\r");
  await until(() => shown().split("\n").at(-2).includes("▸ doing") && / #sales {5,}│/.test(last())); // the one on the screen is always seen
  await press("#terminal\r");
  await until(() => last().includes("▸ doing"));
  guri.editStatus("doing", { collapsed: false });
  await until(() => !last().includes("doing"));
  await sees("▾ doing");
});

test("Tab goes to the other sidebar, and Space opens channels without leaving it", async () => {
  await press(LEFT, "\t");
  await chooses("@guri");
  await press("\t");
  await chooses("#terminal");
  await press(" ");
  await chooses("#terminal");
  await press("\x1b[B");
  await sees("╭ #terminal/trip/hotel");
  await chooses("trip");
  await press(ESCAPE, "#terminal\r");
  await sees("the answer");
});

test("a narrow terminal hides the sidebars until an arrow asks for one", async () => {
  rows.clear();
  output = "";
  screen.terminal.resize(80, 24);
  await sees("the answer");
  expect(shown()).not.toContain("#sales");
  await press(LEFT);
  await sees("#sales");
  await press(ESCAPE);
});

test("a change in ui.js, in sidebar.js or in tui gets to the screen that is open", async () => {
  await press("a draft");
  await sees("a draft");
  guri.sql("INSERT INTO ui (ui, feature, plugin, function) VALUES ('tui', 'new/one', 'tui', 'loading')"); // a path that the screen does not use
  writeFileSync(join(code, "src", "ui.js"), readFileSync(join(code, "src", "ui.js"), "utf8").replace("Enter folds", "Enter FOLDS"));
  writeFileSync(join(code, "src", "sidebar.js"), readFileSync(join(code, "src", "sidebar.js"), "utf8").replace("title: status.name", "title: status.name.toUpperCase()"));
  await Bun.sleep(1_500);
  await sees("a draft");
  await press("\x15", LEFT, UP);
  await until(async () => { await press(UP); return shown().includes("FOLDS"); });
  await sees("▾ DOING");
  await press(ESCAPE);
  provider.answers = ["after the change"];
  await press("@guri again\r");
  await sees("after the change");
}, 20_000);

test("a bot that needs an account asks for it, and the message goes after", async () => {
  await press("@helper do it\r");
  await sees("Connect your Mine account to talk to @helper");
  await sees("get a token");
  await press("hello\r");
  await sees("that is not a token");
  provider.answers = ["with your account"];
  output = "";
  await press("\x1b[200~ token-\r\n  SEC\xa0R\u{200b}ET \x1b[201~", " ");
  await sees("••••••••••••");
  expect(shown()).not.toContain("•".repeat("token-SECRET".length + 1));
  await press("\r");
  await sees("with your account");
  expect(provider.requests.at(-1).account).toBe("token-SECRET");
  await press(UP);
  await Bun.sleep(200);
  expect(shown() + output).not.toContain("SECRET");
  await press("\x05\x15");
});

test("the pop-up also opens in the private conversation, and with only the name", async () => {
  await guri.connect("emilia", "mine", null);
  await press("@helper\r");
  await sees("Connect your Mine account");
  await press("token-SECRET\r");
  await until(() => guri.agent("emilia").subscriptions.mine);
  await Bun.sleep(300);
  await guri.connect("emilia", "mine", null);
  await press("hello\r");
  await sees("Connect your Mine account");
  provider.answers = ["in private"];
  await press("token-SECRET\r");
  await sees("in private");
  expect(guri.find("c.path = 'helper/emilia'").map(({ content }) => content.text).join()).not.toContain("could not finish");
  await press("#terminal\r");
  await sees("with your account");
});

test("without an account Escape gives the message back", async () => {
  await guri.connect("emilia", "mine", null);
  await Bun.sleep(200); // the screen has to know
  await press("@helper wait\r");
  await sees("Connect your Mine account");
  await press("something", ESCAPE);
  await until(() => !shown().includes("Connect your Mine account"));
  await sees("@helper wait");
  await press("\x05\x15");
});

test("Up takes back the messages that wait, and Escape stops the bot", async () => {
  provider.answers = [new Promise(() => {}), "after it"];
  await press("@guri a long one\r");
  await sees("Esc stops it");
  await press("@guri wrong\r", "@guri another\r");
  await sees("@guri another");
  await press(UP);
  await until(() => !guri.find("m.content ->> '$.text' = '@guri another'").length);
  await press("\x05 more\r");
  await sees("@guri another more");
  await press("draft", ESCAPE);
  await sees("emilia stopped guri.");
  await sees("after it");
  expect(JSON.stringify(provider.requests.at(-1).messages)).toMatch(/wrong.*another more/);
  await sees("draft");
  await press("\x05\x15");
});

test("it draws the Markdown of a message, and nothing in it can send codes to the terminal", async () => {
  const words = () => shown().split("@guri draw").at(-1).replaceAll(" (https://example.com/a_b)", "").replace(/\s+|[│─┼]/g, " ").replace(/ +/g, " ");
  rows.clear();
  output = "";
  screen.terminal.resize(88, 50);
  provider.answers = [`${MARKDOWN}\x1b]0;broken\x07\x1b[31m\x9b2J`];
  await press("@guri draw\r");
  await sees("not closed");
  await until(() => words().includes(WORDS), `${WORDS}\nin:\n${words()}`);
  expect(shown()).toContain("guide (https://example.com/a_b)");
  expect(output).toContain("\x1b[1mbold\x1b[0m");
  expect(output).toContain("\x1b[36m    run(");
  expect(output).not.toMatch(/\x1b\]0|\x1b\[31m|\x9b/);
});

test("a whole message is copied as it was written, and a part of one as it is seen", async () => {
  const copies = async (from, to, text) => {
    const [a, b] = [from, to].map((part) => [...rows].findLast(([, row]) => plain(row).includes(part)));
    const at = ([number, row], part, after) => `${plain(row).indexOf(part) + 1 + after};${number}`;
    await press(`\x1b[<0;${at(a, from, 0)}M`, `\x1b[<32;${at(b, to, to.length - 1)}M`, `\x1b[<0;${at(b, to, to.length - 1)}m`);
    await until(() => existsSync(copied) && readFileSync(copied, "utf8") === text, `${text}\ncopied, and not:\n${existsSync(copied) && readFileSync(copied, "utf8")}`);
  };
  await copies("The plan", "**not closed", MARKDOWN);
  await copies("@guri draw", "**not closed", `@guri draw\n\n@guri ${MARKDOWN}`);
  await copies("First", "not very wide", "First, with a guide (https://example.com/a_b) and a text that is long enough to go on in the next row of any screen that is not very wide");
  await copies("if (a)", "or in a terminal", MARKDOWN.match(/if \(a\)[^]*terminal/)[0]);
});

test("/quit closes it", async () => {
  await press("/quit\r");
  expect(await screen.exited).toBe(0);
});
