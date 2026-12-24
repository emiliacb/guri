import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MARKDOWN, WORDS } from "../markdown.js";
import { PASSWORD, ROOT, addViews, createGateway, provider, until, views } from "../setup.js";

const [UP, DOWN, RIGHT, LEFT] = ["A", "B", "C", "D"].map((letter) => `\x1b[${letter}`);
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
/** The rows of the left sidebar, without what they have at the end. */
const listed = () => [...rows].sort(([a], [b]) => a - b).map(([, row]) => plain(row.split("\x1b[1G").at(-1)).split("│")[0].replace(/[ ›]+$/, "").trim()).filter(Boolean);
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
  await chooses("trip");
  await press(LEFT);
  await chooses("#terminal");
  await press(RIGHT);
  await chooses("trip");
  await press(ESCAPE, RIGHT);
  await chooses("@guri");
  await press(ESCAPE, "text");
  await until(() => !chosen());
  await sees("text");
  await press("\x15");
});

test("the sidebar shows one level: what the conversation on the screen has inside, or where it is", async () => {
  const is = (...wanted) => until(() => listed().join() === wanted.join(), `${wanted} in the sidebar`);
  await is("‹ #terminal", "trip");
  await press("#sales\r");
  await is("#sales", "#terminal");
  await press("#terminal/trip\r");
  await is("‹ #terminal/trip", "hotel");
  await press("#terminal/trip/hotel\r");
  await is("‹ #terminal/trip", "hotel");
  await press(LEFT);
  await chooses("hotel");
  await press(RIGHT);
  await is("‹ #terminal/trip", "hotel");
  await press(LEFT);
  await chooses("trip");
  await is("‹ #terminal", "trip");
  await press(LEFT);
  await chooses("#terminal");
  await is("#sales", "#terminal");
  await press("\r");
  await is("‹ #terminal", "trip");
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
  await press(LEFT, LEFT, UP);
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
  provider.answers = [[["bash", { command: "sleep 2" }]], "slow answer"];
  await press("@guri slow\r", LEFT, LEFT);
  await until(() => /▾ doing[^]*▾ working\s+• 1/.test(listed().join()), "working in the sidebar");
  await sees("slow answer");
  await until(() => !listed().join().includes("working"));
  await press(ESCAPE);
  expect(() => guri.editChannel(1, { status: "working" })).toThrow("only while");
  expect(() => guri.editStatus("working", { remove: true })).toThrow("always there");
});

test("a folded status goes to the end of the column", async () => {
  const last = () => shown().split("\n").at(-1);
  await press(LEFT, LEFT);
  await until(() => /^#terminal,▾ doing +d 1,#sales$/.test(listed().join()));
  expect(last()).not.toContain("doing");
  guri.editStatus("doing", { collapsed: true });
  await until(() => last().includes("▸ doing"));
  await press(ESCAPE, "#sales\r");
  await until(() => listed().at(-2).startsWith("▸ doing") && listed().at(-1) === "#sales"); // the one on the screen is always seen
  await press("#terminal\r", LEFT, LEFT);
  await until(() => last().includes("▸ doing"));
  guri.editStatus("doing", { collapsed: false });
  await until(() => !last().includes("doing"));
  await sees("▾ doing");
  await press(ESCAPE);
});

test("Tab goes to the other sidebar, and Space opens a channel and stays, without the arrows opening others", async () => {
  await press(LEFT, "\t");
  await chooses("@guri");
  await press("\t", LEFT);
  await chooses("#terminal");
  await press(DOWN, DOWN, " ");
  await chooses("#sales");
  await until(() => shown().split("\n").at(-1).includes("#sales"));
  await press(UP, UP);
  await chooses("#terminal");
  expect(shown()).not.toContain("the answer");
  await press(" ");
  await sees("the answer");
  await chooses("#terminal");
  expect(listed()).toContain("#sales");
  await press(ESCAPE);
  await until(() => listed().join() === "‹ #terminal,trip");
});

test("a narrow terminal hides the sidebars until an arrow asks for one", async () => {
  rows.clear();
  output = "";
  screen.terminal.resize(80, 24);
  await sees("the answer");
  expect(shown()).not.toContain("trip ");
  await press(LEFT);
  await chooses("trip");
  await press(LEFT);
  await sees("#sales");
  await press(ESCAPE);
});

test("a change in ui.js, in sidebar.js or in tui gets to the screen that is open", async () => {
  await press("a draft");
  await sees("a draft");
  writeFileSync(join(code, "src", "ui.js"), readFileSync(join(code, "src", "ui.js"), "utf8").replace("connect your", "CONNECT your"));
  writeFileSync(join(code, "src", "sidebar.js"), readFileSync(join(code, "src", "sidebar.js"), "utf8").replace("key becomes", "KEY becomes"));
  await Bun.sleep(1_500);
  await sees("a draft");
  await press("\x15", "/@");
  await sees("CONNECT your Mine account");
  await press("\x15", LEFT, LEFT);
  await until(async () => { await press(UP); return shown().includes("KEY becomes"); });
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

test("the private conversations have the same levels at the right", async () => {
  const right = () => [...rows].sort(([a], [b]) => a - b).map(([, row]) => plain(row).split("│").at(-1).replace(/[ ›]+$/, "").trim()).filter(Boolean).join();
  const is = (wanted) => until(() => right() === wanted, `${wanted} at the right`);
  screen.terminal.resize(130, 24);
  guri.create("@guri/plan", "emilia");
  await press(RIGHT, "\r");
  await is("‹ @guri,plan");
  await press(RIGHT, " ");
  await chooses("plan");
  await until(() => shown().split("\n").at(-1).includes("@guri/plan"));
  await is("‹ @guri,plan");
  await press(LEFT);
  await chooses("@guri");
  await is("@guri,@helper");
  await press(DOWN);
  await chooses("@helper");
  expect(shown().split("\n").at(-1)).toContain("@guri/plan");
  await press(UP, RIGHT);
  await chooses("plan");
  await press(ESCAPE);
  await is("‹ @guri,plan");
  await press("#terminal\r");
  await is("@guri,@helper");
});

test("the views of the plugins are tabs of the left sidebar, which are only asked for when they are seen", async () => {
  screen.terminal.resize(130, 24);
  await press("#terminal\r");
  await sees("‹ #terminal");
  expect(shown()).not.toContain("Channels");
  addViews(guri);
  await sees(" Channels  Notes  Empt…");
  expect(shown().split("\n").every((row) => Bun.stringWidth(row.split("│")[0]) <= 130)).toBe(true);
  await Bun.sleep(1_000); // the screen opens again, because there is another plugin
  expect(views.asked).toEqual([]);

  await press(LEFT, LEFT, LEFT);
  await chooses("Channels");
  await press(RIGHT);
  await chooses("Notes");
  await sees("▾ errands");
  await sees("milk <b>n… two lit… ›");
  expect(views.asked).toEqual(["emilia"]);
  await press(LEFT, RIGHT, DOWN);
  await chooses("▾ doing");
  await press(DOWN);
  await chooses("milk");
  await sees("two liters of it · Enter taste · x throw away · 3 fail");
  const asked = views.asked.length;
  guri.onRefresh("GET /notes");
  guri.onRefresh("GET /notes/none");
  await until(() => views.asked.length === asked + 1);
  await Bun.sleep(300);
  expect(views.asked).toHaveLength(asked + 1);
});

test("the actions of a row are done with their keys, and one that asks waits for the answer", async () => {
  const before = JSON.stringify([guri.channelRows(), guri.statuses()]);
  await press("m", " ");
  await until(() => !chosen()); // no action has that key, so it is for the text
  await press("\x15", LEFT, " ");
  await until(() => views.done.join() === "emilia taste");
  await chooses("milk");
  await press("x");
  await chooses("throw away");
  await sees("Is it over?");
  await press(ESCAPE);
  await until(() => !shown().includes("Is it over?"));
  await press("x", DOWN, "\r");
  await chooses("milk");
  expect(views.done).toHaveLength(1);
  await press("x", "\r");
  await until(() => views.done.join() === "emilia taste,emilia throw");
  await press("3");
  await sees("there is no POST /notes/gone");
  await press(RIGHT);
  await chooses("the brand");
  await sees("‹ milk <b>now</b>");
  expect([...rows.values()].join("")).not.toContain("\x1b[2J");
  await press(LEFT);
  await chooses("milk");
  await press(DOWN, DOWN, "\r");
  await until(() => shown().split("\n").at(-1).includes("#sales"));
  expect(JSON.stringify([guri.channelRows(), guri.statuses()])).toBe(before);
  await press("#terminal\r");
}, 10_000);

test("a tab that is empty or fails says it, and the keys go on", async () => {
  await press(LEFT, LEFT);
  await chooses("Notes");
  await press(RIGHT);
  await chooses("Empty");
  await sees("Nothing here yet");
  await press(UP, DOWN, "\r", RIGHT);
  await chooses("A title that does");
  await sees("no notes today");
  expect(shown()).toContain("‹");
  await press(RIGHT, "\t");
  await chooses("@guri");
  await press("\t");
  await chooses("A title that does");
  await press("hello");
  await sees("hello");
  await press("\x15", LEFT, LEFT, LEFT, LEFT);
  await chooses("Channels");
  await press("\r");
  await chooses("trip");
  await press(LEFT, LEFT, RIGHT);
  await chooses("Notes");
  await press(ESCAPE);
});

test("the master key takes a tab to the other side, and the channels stay", async () => {
  await press(LEFT, LEFT);
  await chooses("Notes");
  await press("m", LEFT);
  await sees("↔");
  await press(RIGHT);
  await until(() => shown().split("\n")[0].includes("Private  Notes"));
  expect(listed()[0]).toBe("Channels  Empty  A ti…");
  await press("\r", LEFT);
  await chooses("Private");
  await press("m", RIGHT);
  await until(() => !chosen()); // it is for the text: this one stays where it is
  await press("\x15", RIGHT, LEFT, RIGHT, "m", LEFT);
  await until(() => listed()[0].startsWith("Channels  Notes"));
  expect(shown()).not.toContain("Private");
  await press("m", ESCAPE);
});

test("the routines are in their own tab, and not with the channels", async () => {
  guri.routines.create({ first: "2099-01-01T09:00", every: "1d", text: "check the mail" }, { person: "emilia", bot: "guri" });
  guri.create("routines/check-mail-1", "emilia");
  await sees("‹ Routines ");
  await press(LEFT, LEFT, LEFT);
  await chooses("Routines");
  await sees("▾ opened");
  await press(DOWN);
  await chooses("@guri check");
  await sees("1d · next 2099-01-01 09:00 UTC");
  await press("s");
  await sees("It will not be written again");
  await press("\r");
  await until(() => !shown().includes("@guri check"));
  await press(ESCAPE, LEFT, "\r"); // the first one that is not a status
  await until(() => shown().split("\n").at(-1).includes("#routines/check-mail-1"));
  await press(LEFT, LEFT, LEFT);
  await chooses("Channels");
  await sees("#sales");
  expect(listed()).not.toContain("#routines");
  await press(ESCAPE, "#terminal\r", LEFT, LEFT, LEFT, RIGHT, RIGHT);
  await chooses("Notes");
  await press(ESCAPE);
}, 10_000);

test("a tab of a sidebar that is hidden is not asked for until it is opened", async () => {
  screen.terminal.resize(80, 24);
  await Bun.sleep(300);
  const asked = views.asked.length;
  guri.onRefresh("GET /notes");
  await Bun.sleep(300);
  expect(views.asked).toHaveLength(asked);
  await press(LEFT);
  await until(() => views.asked.length === asked + 1);
  await chooses("milk");
  await press(ESCAPE);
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

test("the owner invites and the password changes without a word of it in a channel, and who was invited chooses theirs", async () => {
  const before = guri.lastId();
  await press("/invite bea\r");
  await sees("For bea, once and for a day");
  const link = readFileSync(copied, "utf8");
  expect(link).toStartWith(`${guri.url}/#invite=`);

  await press("/password\r");
  await sees("Change your password");
  await sees("Write the password that you have and");
  await press(`${PASSWORD}\r`);
  await sees("Write the new password and");
  await press("a new pass word");
  await sees("•".repeat("a new pass word".length));
  await press("\r");
  await sees("Write the new password again and");
  await press("another one\r");
  await sees("the new passwords do not match");
  await press(`${PASSWORD}\r`, "a new pass word\r", "a new pass word\r");
  await sees("Your password changed");
  expect(shown()).not.toContain("a new pass word");
  expect([guri.lastId(), await guri.sessions.open({ name: "emilia", password: "a new pass word" }).then(({ token }) => token.length)]).toEqual([before, 43]);

  let said = "";
  const other = Bun.spawn([process.execPath, join(code, "src", "main.js"), "tui", "--dir", guri.dir], { terminal: { cols: 130, rows: 24, data: (_, data) => { said += plain(new TextDecoder().decode(data)); } }, env: { ...process.env, TERM: "xterm-256color" } });
  for (const [label, line] of [["Username", "bea"], ["Password", ""], ["Invitation", link.split("=")[1]], ["New password", "the password of bea"], ["Again", "the password of bea"]]) {
    await until(() => said.includes(label), label);
    other.terminal.write(`${line}\r`);
  }
  await until(() => said.includes("No channel is open"), () => said.slice(-500));
  expect(said).not.toContain("the password of bea");
  other.kill();
});

test("/quit closes it", async () => {
  await press("/quit\r");
  expect(await screen.exited).toBe(0);
});
