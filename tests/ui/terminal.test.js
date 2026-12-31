import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MARKDOWN, WORDS } from "../markdown.js";
import { addViews, createGateway, listView, provider, settle, until, views } from "../setup.js";
import { DOWN, ESCAPE, LEFT, RIGHT, UP, createTerminal, inkOf, plain } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
const { chooses, chosen, code, copied, listed, open, press, rows, sees, shown } = terminal;

beforeAll(async () => {
  for (const path of ["terminal/trip", "terminal/trip/hotel", "sales"]) guri.create(path, "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  guri.config.defaults.bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  await open();
});

test("it starts without a channel, and a message has nowhere to go", async () => {
  await sees("Message…");
  await press("hello\r");
  await sees("A channel is missing");
  await sees("hello");
  await press(ESCAPE, "\x05\x15", "#terminal\r");
  await until(() => !shown().includes("Message…"));
});
afterAll(() => terminal.screen.kill());

test("it sends a message and shows the answer", async () => {
  provider.answers = ["the answer"];
  await press("@guri a question\r");
  await sees("the answer");
});

test("the left arrow opens the channels and the conversations, and Escape goes back to the text", async () => {
  await press(LEFT);
  await chooses("#terminal");
  await press(RIGHT);
  await chooses("trip");
  await press(LEFT);
  await chooses("#terminal");
  await press(ESCAPE, RIGHT);
  await chooses("All"); // at the right
  await press("text");
  await sees("text");
  await press("\x15");
});

const AROUND = ["guri", "╥ Board", "¶ Wiki", "○ Routines", "∞ Files", "Channels", "Direct messages", "emilia"]; // what is there with any channels
const places = () => listed().filter((row) => !AROUND.some((one) => row.startsWith(one)));

test("the sidebar has the channels, with what they have inside below them, and the people before the agents", async () => {
  const is = (...wanted) => until(() => places().join() === wanted.join(), `${wanted} in the sidebar, and not ${places()}`);
  expect(listed().filter((row) => !places().includes(row))).toEqual(["guri", "╥ Board", "¶ Wiki", "○ Routines", "∞ Files", "Channels", "Direct messages", "guri", "emilia"]);
  await is("#sales", "#terminal", "trip", "ana", "helper");
  await press("#sales\r");
  await is("#sales", "#terminal", "ana", "helper");
  await press("#terminal/trip/hotel\r");
  await is("#sales", "#terminal", "trip", "hotel", "ana", "helper");
  await press(LEFT);
  await chooses("hotel");
  await press(LEFT);
  await chooses("trip");
  await press(LEFT);
  await is("#sales", "#terminal", "trip", "ana", "helper");
  await press(LEFT);
  await chooses("#terminal");
  await press("\r");
  await until(() => shown().split("\n").at(-1).includes("#terminal ") && !chosen());
  expect(shown()).not.toMatch(/doing|working/);
});

test("the search is over the conversation, and the person is a row of the sidebar", async () => {
  await terminal.click("⌕ Search");
  await sees("Enter goes");
  await press(ESCAPE, LEFT, UP, UP, UP, UP, UP, UP, UP, UP);
  await chooses("emilia");
  await press("\r");
  await sees("Log out");
  await press(ESCAPE, DOWN, "\r");
  await sees("Escape goes to the conversation");
  await press(ESCAPE, "\x14");
  await sees("Escape goes to the conversation");
  await press(ESCAPE);
  await sees("#terminal");
  await press(ESCAPE);
});

test("two Backspaces with nothing written leave the channel, and holding it down does not", async () => {
  await press("abc");
  for (let i = 0; i < 9; i++) { terminal.screen.terminal.write("\x7f"); await Bun.sleep(30); }
  await Bun.sleep(300);
  expect(shown()).not.toContain("Message…");
  for (const key of ["a", "\x7f", "\x7f"]) { await Bun.sleep(150); await press(key); }
  expect(shown()).not.toContain("Message…");
  await press("x", "\x7f");
  for (let i = 0; i < 2; i++) { await Bun.sleep(150); await press("\x7f"); }
  await sees("Message…");
  await press("#terminal\r");
  await until(() => !shown().includes("Message…"));
});

test("the master key moves a channel among the ones of its level, and the people stay", async () => {
  await press(LEFT, UP);
  await chooses("#sales");
  await press("m", DOWN, "\r");
  await until(() => places().join().startsWith("#terminal,trip,#sales"));
  await press("m", UP, "\r");
  await until(() => places().join().startsWith("#sales,#terminal,trip"));
  await press(ESCAPE);
});

test("Space opens a channel and stays, without the arrows opening others", async () => {
  await press(LEFT, UP, " ");
  await chooses("#sales");
  await until(() => shown().split("\n").at(-1).includes("#sales"));
  await press(DOWN);
  await chooses("#terminal");
  expect(shown()).not.toContain("the answer");
  await press(" ");
  await sees("the answer");
  await chooses("#terminal");
  await press(ESCAPE);
});

test("a narrow terminal hides the sidebars until an arrow asks for one", async () => {
  rows.clear();
  terminal.output = "";
  terminal.screen.terminal.resize(80, 24);
  await sees("the answer");
  expect(shown()).not.toContain("Direct messages");
  await press(LEFT);
  await chooses("#terminal");
  await sees("Direct messages");
  await press(ESCAPE);
});

test("a change in a file of src or in tui gets to the screen that is open", async () => {
  await press("a draft");
  await sees("a draft");
  writeFileSync(join(code, "src", "opened.js"), readFileSync(join(code, "src", "opened.js"), "utf8").replace('name.split("/").at(-1)', 'name.split("/").at(-1).toUpperCase()'));
  writeFileSync(join(code, "src", "sidebar.js"), readFileSync(join(code, "src", "sidebar.js"), "utf8").replace("shows what you can do here", "SHOWS what you can do here"));
  await sees("TRIP ›");
  await sees("a draft");
  await press("\x15");
  await sees("TRIP ›");
  await press(LEFT);
  await until(async () => { await press(UP); return shown().includes("SHOWS what you can do here"); });
  await press(ESCAPE);
  provider.answers = ["after the change"];
  await press("@guri again\r");
  await sees("after the change");
}, 20_000);

test("a bot that needs an account asks for it, and the message goes after", async () => {
  await press("@helper do it\r");
  await sees("Connect your Mine account to talk to helper");
  await sees("get a token");
  await press("hello\r");
  await sees("that is not a token");
  provider.answers = ["with your account"];
  terminal.output = "";
  await press("\x1b[200~ token-\r\n  SEC\xa0R\u{200b}ET \x1b[201~", " ");
  await sees("••••••••••••");
  expect(shown()).not.toContain("•".repeat("token-SECRET".length + 1));
  await press("\r");
  await sees("with your account");
  expect(provider.requests.at(-1).account).toBe("token-SECRET");
  await press(UP);
  await Bun.sleep(200);
  expect(shown() + terminal.output).not.toContain("SECRET");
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
  await sees("@Guri another");
  await press(UP);
  await until(() => !guri.find("m.content ->> '$.text' = '@guri another'").length);
  await press("\x05 more\r");
  await sees("@Guri another more");
  await press("@guri nothing\r");
  await sees("@Guri nothing");
  await press("\x18"); // the last message
  await sees("r removes it");
  await press("r");
  await until(() => !guri.find("m.content ->> '$.text' = '@guri nothing'").length, "it is removed");
  await until(() => !shown().includes("@Guri nothing"), "it is not on the screen");
  await press("draft", ESCAPE);
  await sees("emilia stopped guri.");
  await sees("after it");
  expect(JSON.stringify(provider.requests.at(-1).messages)).toMatch(/wrong.*another more/);
  await sees("draft");
  await press("\x05\x15");
});

/** Gives the keys to a row of the left sidebar. */
async function to(row) {
  await press(ESCAPE, LEFT);
  await until(async () => { if (chosen().includes(row)) return true; await press(UP); return false; }, () => `${row} chosen in:\n${shown()}`);
}

/** Changes something of the plugins, and waits until the screen opens again because of it. */
async function opensAgain(change) {
  terminal.output = "";
  change();
  await until(() => terminal.output.includes("\x1b[?1049h"), "the screen opens again", 5_000);
}

test("the views of the plugins are links of the left sidebar, which are only asked for once they are among the lists", async () => {
  terminal.screen.terminal.resize(160, 40);
  await press("#terminal\r");
  await opensAgain(() => addViews(guri));
  await sees("Notes");
  await sees("A title that does");
  await press("\x15"); // once it is done the screen has all that it asked for
  for (const { path, title } of guri.views()) if (["Notes", "Empty", "A title that does not fit in any sidebar"].includes(title)) await listView(guri, path);
  await sees("▴ errands");
  await to("Notes");
  await sees("Notes · Enter folds it · Space takes it");
  expect(views.asked).toEqual(["emilia"]);
  await press(RIGHT);
  await chooses("▴ doing");
  await press(DOWN);
  await chooses("milk");
  await sees("two liters of it · Enter taste · x throw away · 3 fail");
  const asked = views.asked.length;
  guri.onRefresh("GET /notes");
  guri.onRefresh("GET /notes/none");
  await until(() => views.asked.length === asked + 1);
  await Bun.sleep(300);
  expect(views.asked).toHaveLength(asked + 1);
}, 10_000);

test("the actions of a row are done with their keys, and one that asks waits for the answer", async () => {
  const before = JSON.stringify([guri.channelRows(), guri.statuses()]);
  await press("m", " ");
  await until(() => !chosen()); // no action has that key, so it is for the text
  await press("\x15");
  await to("milk");
  await press(" ");
  await until(() => views.done.join() === "emilia taste");
  await chooses("milk");
  await press("x");
  await chooses("Cancel");
  await sees("Is it over?");
  await press(ESCAPE);
  await until(() => !shown().includes("Is it over?"));
  await press("x", "\r");
  await chooses("milk");
  expect(views.done).toHaveLength(1);
  await press("x", UP, "\r");
  await until(() => views.done.join() === "emilia taste,emilia throw");
  await press("3");
  await sees("there is no POST /notes/gone");
  await press(RIGHT, RIGHT);
  await chooses("the brand");
  expect([...rows.values()].join("")).not.toContain("\x1b[2J");
  await press(LEFT, LEFT);
  await chooses("milk");
  await press(DOWN, DOWN, "\r");
  await until(() => shown().split("\n").at(-1).includes("#sales"));
  expect(JSON.stringify([guri.channelRows(), guri.statuses()])).toBe(before);
  await press("#terminal\r");
}, 10_000);

test("a part that is empty or fails says it, and the keys go on", async () => {
  await to("Empty");
  await sees("Nothing here yet");
  await press(DOWN);
  await chooses("A title that");
  await sees("no notes today");
  await press("hello");
  await sees("hello");
  await press("\x15");
  for (const title of ["A title that", "Empty"]) {
    await to(title);
    await press(LEFT);
  }
  await until(() => !/Nothing here yet|no notes today/.test(shown()));
  await to("milk");
  await press("m");
  await until(() => !chosen()); // a row of a view stays where it is, so it is for the text
  await press("\x15");
});

test("a part of a sidebar that is hidden is not asked for until it is opened", async () => {
  terminal.screen.terminal.resize(80, 40);
  await Bun.sleep(300);
  const asked = views.asked.length;
  guri.onRefresh("GET /notes");
  await Bun.sleep(300);
  expect(views.asked).toHaveLength(asked);
  await press(LEFT);
  await until(() => views.asked.length === asked + 1);
  await sees("milk");
  await press(ESCAPE);
});

test("it draws the Markdown of a message, and nothing in it can send codes to the terminal", async () => {
  const words = () => shown().split("@Guri draw").at(-1).replaceAll(" (https://example.com/a_b)", "").replace(/\s+|[│─┼]/g, " ").replace(/ +/g, " ");
  rows.clear();
  terminal.output = "";
  terminal.screen.terminal.resize(88, 50);
  provider.answers = [`${MARKDOWN}\x1b]0;broken\x07\x1b[31m\x9b2J`];
  await press("@guri draw\r");
  await sees("not closed");
  await until(() => words().includes(WORDS), `${WORDS}\nin:\n${words()}`);
  expect(shown()).toContain("guide (https://example.com/a_b)");
  expect(terminal.output).toContain("\x1b[1mbold\x1b[0m");
  expect(terminal.output).toContain(`\x1b[${inkOf("lead")}m    run(`);
  expect(terminal.output).not.toMatch(/\x1b\]0|\x1b\[31m|\x9b/);
});

/** Drags the mouse from the first letter of a part to the last one of another. */
async function select(from, to = from) {
  const [a, b] = [from, to].map((part) => [...rows].findLast(([, row]) => plain(row).includes(part)));
  const at = ([number, row], part, after) => `${plain(row).indexOf(part) + 1 + after};${number}`;
  await press(`\x1b[<0;${at(a, from, 0)}M`, `\x1b[<32;${at(b, to, to.length - 1)}M`, `\x1b[<0;${at(b, to, to.length - 1)}m`);
  await sees("Ctrl+C copies it");
}
const isLeft = () => until(() => !shown().includes("Ctrl+C copies it"));

test("Ctrl+C copies what is selected, a whole message as it was written and a part of one as it is seen", async () => {
  await settle(guri); // the rows move when the bot ends
  writeFileSync(copied, "from before");
  let before = "from before";
  const copies = async (from, to, text) => {
    await select(from, to);
    expect(readFileSync(copied, "utf8")).toBe(before);
    before = text;
    await press("\x03");
    await until(() => existsSync(copied) && readFileSync(copied, "utf8") === text, `${text}\ncopied, and not:\n${existsSync(copied) && readFileSync(copied, "utf8")}`);
  };
  await copies("The plan", "**not closed", MARKDOWN);
  await copies("@Guri draw", "**not closed", `@guri draw\n\nguri ${MARKDOWN}`);
  await copies("First", "not very wide", "First, with a guide (https://example.com/a_b) and a text that is long enough to go on in the next row of any screen that is not very wide");
  await copies("if (a)", "or in a terminal", MARKDOWN.match(/if \(a\)[^]*terminal/)[0]);
  writeFileSync(copied, "");
  await isLeft();
  await select("if (a)", "or in a terminal");
  terminal.output = "";
  guri.dispatch({ channel: guri.channelId("terminal"), author: "ana", content: { text: "one that comes later" } });
  await sees("one that comes later");
  expect(terminal.output).toMatch(/\x1b\[7m[^\x1b]*or in a terminal/); // it goes up with its text
  await terminal.click("Ctrl+C copies it");
  await until(() => readFileSync(copied, "utf8") === before);
  await until(() => !shown().includes("Selected"));
});

test("a selection goes once it is copied, and when its text is not seen any more", async () => {
  await select("one that comes later");
  await press("\x03");
  await isLeft();
  await until(() => readFileSync(copied, "utf8") === "one that comes later");

  for (const name of ["here", "there"]) {
    guri.create(name, "emilia");
    guri.dispatch({ channel: guri.channelId(name), author: "ana", content: { text: "the same in the two" } });
  }
  const go = async (name) => { await press("\x0b"); await press(`#${name}\r`); await sees("the same in the two"); };
  await go("here");
  await select("the same in the two");
  await go("there");
  await isLeft();
  await select("the same in the two");
  for (let i = 0; i < 60; i++) guri.dispatch({ channel: guri.channelId("there"), author: "ana", content: { text: i === 59 ? "the same in the two" : `line ${i}` } });
  await sees("line 58");
  await isLeft();
  await press("\x0b");
  await press("#terminal\r");
  await sees("one that comes later");
});

test("a selection stays when the screen opens again, and Ctrl+C copies it", async () => {
  guri.dispatch({ channel: guri.channelId("terminal"), author: "ana", content: { text: "one that is still there" } });
  await sees("one that is still there");
  await select("one that is still there");
  await opensAgain(() => writeFileSync(join(guri.dir, "plugins", "notes", "changed"), ""));
  await press("\x03");
  await until(() => readFileSync(copied, "utf8") === "one that is still there");
}, 10_000);

test("who was invited chooses their password", async () => {
  const { link } = await guri.call("POST /invites", { name: "bea" }, { person: "emilia" });
  let said = "";
  const other = Bun.spawn([process.execPath, "--preload", join(import.meta.dir, "..", "settled-terminal.js"), join(code, "src", "main.js"), "tui", "--dir", guri.dir], { terminal: { cols: 160, rows: 24, data: (_, data) => { said += plain(new TextDecoder().decode(data)); } }, env: { ...process.env, TERM: "xterm-256color" } });
  for (const [label, line] of [["Username", "bea"], ["Password", ""], ["Invitation", link.split("=")[1]], ["New password", "the password of bea"], ["Again", "the password of bea"]]) {
    await until(() => said.includes(label), label);
    other.terminal.write(`${line}\r`);
  }
  await until(() => said.includes("Message…"), () => said.slice(-500), 10_000); // a password is slow to check on purpose
  expect(said).not.toContain("the password of bea");
  other.kill();
}, 15_000);

test("an Enter that waited for an image that fails does not send the message without it", async () => {
  const image = join(code, "photo.png");
  writeFileSync(image, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  const path = guri.paths.get("POST /images");
  const { run } = path;
  const asked = Promise.withResolvers();
  const answer = Promise.withResolvers();
  path.run = () => { asked.resolve(); return answer.promise; };
  const before = guri.sql("SELECT count(*) AS n FROM messages");
  await press("\x05\x15", "look at ", `\x1b[200~${image}\x1b[201~`);
  await asked.promise;
  await press("and this", "\r");
  answer.reject(new Error("the image is too big"));
  await sees("the image is too big");
  await sees("photo.pngand this");
  await Bun.sleep(200); // a message that was sent would be here
  expect(guri.sql("SELECT count(*) AS n FROM messages")).toEqual(before);
  expect(shown()).toContain("the image is too big");
  path.run = run;
  await press("\x05\x15");
}, 10_000);

test("a paste only writes its text, also the control characters that it brings", async () => {
  await press("\x05\x15", "\x1b[200~\x1b[31mred\x1b[0m\x03 and \x15done\x1b[201~");
  await sees("red and done");
  await press("\x05\x15");
});

test("Up and Down move in a text of more than one row, before what was sent", async () => {
  await press("\x05\x15", "\x1b[200~first\nsecond\x1b[201~", UP, "!", DOWN, "?");
  await sees("first!");
  await sees("second?");
  await press("\x05\x15");
});

test("the keys that move the edge of a sidebar do nothing while none has the keys", async () => {
  await press("\x1b[1;4D", "\x1b[1;4C", "still open");
  await sees("still open");
  await press("\x05\x15");
});

test("/ in a sidebar goes to a channel by how its name starts, also with the letter that moves a row", async () => {
  guri.create("mojo", "emilia");
  await press(LEFT);
  await sees("#mojo");
  await press("/mo");
  await chooses("#mojo");
  await press("\r");
  await until(() => shown().split("\n").at(-1).includes("#mojo ▾"));
  expect(shown().split("\n").at(-1)).not.toContain("/mo");
});

test("an Enter that is pressed as soon as the screen opens sends what is written", async () => {
  terminal.screen.kill();
  await terminal.screen.exited;
  terminal.output = "";
  rows.clear();
  await terminal.launch();
  while (!terminal.output.includes("\x1b[?1049h")) await Bun.sleep(0);
  terminal.screen.terminal.write("/settings accounts\r");
  await sees("Settings › Accounts");
  await press(ESCAPE, ESCAPE);
  await until(() => !shown().includes("Settings › "));
  await press("#terminal\r");
  await until(() => !shown().includes("Message…"));
}, 20_000);

test("/quit closes it, and who logs in next does not get what the one before wrote", async () => {
  await press("\x05\x15", "the secret plan\r", "half a letter", "\x05\x15", "/quit\r");
  expect(await terminal.screen.exited).toBe(0);
  terminal.output = "";
  rows.clear();
  await open();
  await press(UP);
  expect(shown().split("\n").at(-1)).not.toMatch(/secret plan|half a letter|quit/); // what was sent is in the last conversations
}, 10_000);
