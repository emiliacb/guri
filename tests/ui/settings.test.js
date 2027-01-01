/** The settings in the terminal, by its keys and at several widths. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PARTS, PRESETS } from "../../src/palette.js";
import { placeOf, shadeAt } from "../../src/shades.js";
import { colorOf } from "../../src/who.js";
import { PASSWORD, addPlugin, client, createData, createGateway, provider, say, until } from "../setup.js";
import { DOWN, ESCAPE, LEFT, RIGHT, UP, createTerminal, inkOf, plain } from "../terminal.js";

const dir = createData();
const pigeon = (name) => ({ function: name, help: "is for the tests", when: "pigeon" });
addPlugin(dir, "pigeon", "export const open = (_, { signal }) => new Promise((done) => signal.addEventListener('abort', done)); export const send = () => {};", {
  about: { title: "Pigeon\x1b[2J", help: "Letters by air" }, "bridge/pigeon/open": pigeon("open"), "bridge/pigeon/send": pigeon("send"),
});
const guri = createGateway(dir);
const terminal = createTerminal(guri);
const { chooses, chosen, click, copied, open, press, rows, sees, shown } = terminal;
const gone = (text) => until(() => !shown().includes(text), () => `${text} is still in:\n${shown()}`);
const config = () => JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
const title = (text) => until(() => shown().split("\n")[0].trim() === text, () => `${text} and not ${shown().split("\n")[0]}`);
/** Opens a section with the command, from anywhere. */
const go = async (section) => {
  for (let i = 0; i < 4 && shown().startsWith(" Settings"); i++) await press(ESCAPE);
  await press(`/settings ${section}\r`);
};
const resize = async (columns, height) => {
  rows.clear();
  terminal.output = "";
  terminal.screen.terminal.resize(columns, height);
  await until(() => rows.size === height);
};

beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  guri.saveConfig(guri.config = { ...guri.config, plugins: { pigeon: {} } });
  guri.opened = guri.config;
  guri.readPaths();
  await open();
});
afterAll(() => {
  terminal.screen.kill();
  guri.close();
});

test("/settings opens them in the place of the conversation, and the arrows go through them", async () => {
  await press("#terminal\r", "/sett");
  await sees("/settings section?");
  await press("ings\r");
  await title("Settings › Profile");
  await chooses("Profile");
  expect(shown()).not.toContain("#sales");
  for (const name of ["You", "This guri", "Accounts", "Team", "Plugins", "Advanced", "Encryption", "which is what others write to mention you"]) expect(shown()).toContain(name);
  await press(DOWN);
  await title("Settings › Accounts");
  await press(UP, UP);
  await title("Settings › Wiki"); // the plugins are the last ones
  while (!shown().startsWith(" Settings › Advanced")) await press(UP);
  await press(RIGHT);
  await chooses("Longest command");
  await press(LEFT);
  await chooses("Advanced");
  await press(ESCAPE);
  await sees("#sales");
  await press("/settings nothing\r");
  await sees("there are no settings called nothing");
  await press(ESCAPE);
});

test("a color is chosen from a few, or in a grid of all of them with the name in it", async () => {
  await go("profile");
  await press(DOWN, DOWN, "\r");
  await chooses("Teal");
  await press(UP, "\r"); // nobody chose one yet, so it begins at the one that they have
  const [across, down] = placeOf(colorOf({ colorOf() {} }, "emilia"));
  const first = shadeAt([Math.round(across * 24) / 24, Math.round(down * 6) / 6]);
  await until(() => terminal.output.includes(`${Bun.color(first, "ansi-16m")}emilia`));
  await press(ESCAPE);
  await chooses("Color");
  await press("\r");
  await chooses("Teal");
  await press(DOWN, "\r");
  await until(() => guri.agent("emilia").color === "#2b7a3d");
  await sees("● Green");
  await press("\r");
  await chooses("✓ Green");
  await press(UP, UP);
  await chooses("Another one");
  await press("\r");
  await sees("Enter saves");
  const painted = () => terminal.output.lastIndexOf(`${Bun.color(colorAt(), "ansi-16m")}emilia`);
  let cell = [9, 5]; // the closest one to green
  const colorAt = () => shadeAt([cell[0] / 24, cell[1] / 6]);
  await until(() => painted() >= 0);
  cell = [10, 4];
  await press(RIGHT, UP);
  await until(() => painted() >= 0);
  await press(ESCAPE);
  expect(guri.agent("emilia").color).toBe("#2b7a3d"); // it stays as it was
  await press("\r", UP, UP, "\r", RIGHT, UP, "\r");
  await until(() => guri.agent("emilia").color === colorAt());
  await sees(`emilia  ● ${colorAt()}`);
});

test("the colors are three, seen in the whole screen before they are saved, and there when it opens again", async () => {
  const now = () => guri.config.colors?.emilia;
  const looks = (colors) => until(() => terminal.output.includes(`\x1b[${inkOf("quiet", colors)}m${"─".repeat(10)}`), () => `the line in the colors of ${JSON.stringify(colors)}`);
  const next = async (...keys) => {
    terminal.output = "";
    await press(...keys);
  };
  const plum = PRESETS.find(({ title: name }) => name === "Plum").colors;
  await go("colors");
  await press("\r");
  await chooses("Brown");
  await next(DOWN);
  await chooses("Plum");
  await looks(plum);
  expect(now()).toBeUndefined();
  await next(ESCAPE);
  await looks();
  await chooses("Colors");
  await press("\r");
  await chooses("Brown");
  await press(DOWN);
  await chooses("Plum");
  await press("\r");
  await until(() => now());
  expect(now()).toEqual(plum);

  await press("\r");
  await chooses("Plum");
  await next(DOWN);
  await looks(PRESETS.find(({ title: name }) => name === "Ink").colors);
  terminal.output = "";
  await click("Your own: Accent");
  await looks(plum); // only what is chosen there is tried
  await press(ESCAPE);

  const seen = () => shown().match(/● (#\w{6})/)?.[1];
  let mine = plum;
  for (const { name, title: said } of PARTS) {
    const choose = async () => {
      await chooses("Colors");
      await press("\r");
      for (let n = 0; n < 7 && !chosen().includes(`Your own: ${said}`); n++) await press(DOWN);
      await press("\r");
      await sees("Enter saves");
    };
    await choose();
    await press("\r");
    await chooses("Colors");
    expect(now()).toEqual(mine); // nothing moved
    await choose();
    const before = seen();
    await next(RIGHT, UP);
    await until(() => seen() !== before);
    const color = seen();
    if (name === "start") await looks({ ...mine, start: color }); // the only one of the three that this view paints with
    expect(now()).toEqual(mine);
    await next(ESCAPE);
    if (name === "start") await looks(mine); // it stays as it was
    await choose();
    await press(RIGHT, UP, "\r");
    mine = { ...mine, [name]: color };
    await until(() => now()[name] === color);
  }
  expect(now()).toEqual(mine);
  terminal.screen.kill();
  terminal.output = "";
  rows.clear();
  await terminal.launch(); // with the session that it had
  await sees("What are we working on?");
  await press("#terminal\r");
  await go("profile");
  await looks(mine);
  await press(DOWN, DOWN);
});

test("a long text keeps its line breaks, the arrows move in it, and Escape leaves it as it was", async () => {
  await press(DOWN);
  await chooses("About you");
  await press("\r", "I like trips", "\n", "\x1b[200~and\rfood\x1b[201~", UP, UP, "\x1b[D", "X", "\r");
  await until(() => guri.agent("emilia").profile);
  expect(guri.agent("emilia").profile).toBe("I Xlike trips\nand\nfood");
  await sees("I Xlike trips and food");
  await press("\r", "more", ESCAPE);
  await chooses("About you");
  expect(guri.agent("emilia").profile).toBe("I Xlike trips\nand\nfood");
  await press("\r", "\x05");
  for (let i = 0; i < 3; i++) await press(DOWN);
  await press("\x15", "\r");
  await until(() => guri.agent("emilia").profile === null);
});

test("the password is written twice, never seen, and what is wrong is said", async () => {
  while (!chosen().includes("Password")) await press(DOWN); // below what the plugins add
  await press("\r");
  await sees("The password that you have");
  terminal.output = "";
  await press(`${PASSWORD}\r`);
  await sees("8 characters or more");
  await press("a new pass word");
  await sees("•".repeat(15));
  await press("\r", "another\r");
  await sees("they are not the same");
  await press("a new pass word\r", "a new pass word\r");
  await sees("Your password changed");
  expect(shown() + terminal.output).not.toContain("a new pass");
  expect((await guri.sessions.open({ name: "emilia", password: "a new pass word" })).person).toBe("emilia");
  await press("\r");
});

test("another session is closed after a yes, and the ones there are change at once", async () => {
  while (!chosen().includes("Open sessions")) await press(DOWN);
  await press("\r");
  await title("Settings › Profile › Open sessions");
  await sees("1 other session is open");
  await client(guri).login("emilia", "a new pass word");
  await sees("2 other sessions are open");
  while (!chosen().includes("this one")) await press(DOWN);
  await press(RIGHT);
  await title("Settings › Profile › Open sessions › a terminal of " + (await import("node:os")).hostname());
  await press(LEFT);
  while (!chosen().includes("Log out everywhere else")) await press(DOWN);
  await press("\r");
  await chooses("Cancel"); // what takes something away starts in the no
  await press("\r");
  await chooses("Log out everywhere else");
  expect(guri.sessions.list("emilia")).toHaveLength(3);
  await press("\r", UP, "\r");
  await sees("2 sessions were closed");
  expect(guri.sessions.list("emilia")).toHaveLength(1);
  await press("\r");
  await gone("Log out everywhere else");
  await press(ESCAPE);
  await title("Settings › Profile");
  await chooses("Open sessions");
});

test("two shortcuts that go together are one row, which asks which one", async () => {
  await go("shortcuts");
  while (!chosen().includes("above or below")) await press(DOWN);
  expect(chosen()).toContain("Alt+↑  Alt+↓");
  await press("\r", DOWN);
  await chooses("Alt+↓");
  await press("\r");
  await sees("Now it is Alt+↓");
  await press(ESCAPE);
  while (!chosen().includes("More shortcuts")) await press(DOWN);
  await press("\r");
  await sees("Opens the settings");
});

test("an account is pasted as the terminal cut it, and taken away", async () => {
  await go("accounts");
  await chooses("Mine");
  await sees("○ not set");
  await press("\r");
  await sees("get a token");
  await press("hello\r");
  await sees("that is not a token");
  terminal.output = "";
  await press("\x1b[200~token-\r\n  SEC\xa0RET \x1b[201~", "\r");
  await until(() => guri.unlocked.get("emilia").accounts.mine === "token-SECRET");
  await sees("● set");
  expect(shown() + terminal.output).not.toContain("SEC");
  await press("\r", DOWN);
  await chooses("Disconnect");
  await press("\r");
  await sees("will not answer you until you connect it again");
  await press(UP, "\r");
  await sees("○ not set");
  expect(guri.unlocked.get("emilia").accounts).toEqual({});
});

test("the code of another service is on the screen, copied, and in no channel", async () => {
  const before = guri.lastId();
  await press(DOWN, "\r");
  await chooses("✓ guri");
  await press("\r");
  await sees("is your code for pigeon");
  const code = shown().match(/guri-\w{5}-\w{5}/)[0];
  await until(() => existsSync(copied) && readFileSync(copied, "utf8") === code);
  expect(guri.bridges.codes.get(code)).toMatchObject({ person: "emilia" });
  expect(guri.lastId()).toBe(before);
  expect([...rows.values()].join("")).not.toContain("\x1b[2J");
  await press("\r");
  await gone(code);
});

test("where to be told of what is not seen is chosen once there is a service, also from another screen", async () => {
  await go("notifications");
  await sees("[Link a service]");
  await press("\r");
  await title("Settings › Accounts");
  await go("notifications");
  guri.bridges.save({ links: [{ bridge: "pigeon", from: "7", name: "Emi", person: "emilia", channel: guri.channelId("terminal"), to: 7, at: Date.now() }] });
  await sees("Besides the browsers where you turned it on");
  await sees("and after a minute if one is"); // the line is cut in two before it
  await press("\r");
  await chooses("✓ Nowhere");
  await press(DOWN, "\r");
  await until(() => guri.attention.away.of("emilia") === "pigeon");
  await chooses("In Pigeon");
  guri.attention.away.set("emilia");
  await chooses("Nowhere");
  guri.bridges.save({ links: [] });
});

test("an agent has a view of its own, with its picture and how it works", async () => {
  await go("team");
  await chooses("guri");
  await press("\r");
  await title("Settings › Team › guri");
  await chooses("the little animal");
  await press("\r", "nothing\r");
  await sees("there is no image there");
  const face = join(dir, "face.png");
  writeFileSync(face, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  await press("\x15", `${face}\r`);
  await until(() => guri.agent("guri").picture);
  await chooses("its own");
  await press("\r", DOWN);
  await chooses("Remove");
  await press("\r");
  await until(() => !guri.agent("guri").picture);
  while (!chosen().includes("Steps")) await press(DOWN);
  await press("\r", "\x15", "40\r");
  await until(() => config().agents?.guri.max_steps === 40);
  await press(ESCAPE);
  await title("Settings › Team");
  await chooses("guri");
});

test("a person is invited and removed", async () => {
  await go("team");
  while (!chosen().includes("Invite somebody")) await press(DOWN);
  await press("\r", "bea\r");
  await chooses("✓ Member");
  await sees("Invite only who you trust");
  await press(DOWN);
  await sees("Only talks in the channels where you add them");
  expect(shown()).not.toContain("Invite only who you trust");
  await press("\r");
  await sees("For bea, as guest, once and for a day");
  await until(() => readFileSync(copied, "utf8").startsWith(`${guri.url}/#invite=`));
  await press("\r");
  await sees("bea");
  while (!chosen().includes("ana")) await press(UP);
  await press("\r");
  await title("Settings › Team › ana");
  await chooses("the little animal");
  while (!chosen().includes("[Remove]")) await press(DOWN);
  await press("\r");
  await sees("ana loses their access now");
  await press(UP, "\r");
  await sees("ana cannot log in anymore");
  expect(guri.agent("ana").password).toBeNull();
  await press("\r");
  await gone("[Remove]");
});

test("with the mouse: a section, an option, one of its choices and the way back", async () => {
  await go("profile");
  await title("Settings › Profile");
  await terminal.click("Advanced");
  await title("Settings › Advanced");
  await terminal.click("Longest command");
  await sees("Enter goes on");
  await terminal.click("Escape goes back");
  await gone("Enter goes on");
  await terminal.click("Escape goes back");
  await terminal.click("Escape goes to the conversation");
  await until(() => !shown().startsWith(" Settings"));
});

test("a plugin says what happens and what it waits for, and a number is checked", async () => {
  await go("plugins");
  await chooses("Blood Browser");
  while (!chosen().includes("Pigeon")) await press(DOWN);
  expect(chosen()).toContain("● on");
  await press("\r");
  await sees("What people write from there will not arrive");
  await press(UP, "\r");
  await chooses("◐ not off yet");
  await sees("It is still on. It is off when the gateway opens again");
  expect(config().plugins.pigeon).toEqual({ enabled: false });
  await press("\r");
  await until(() => config().plugins.pigeon.enabled === undefined);
  await chooses("● on");

  await go("advanced");
  await press("\r", "\x15", "0\r");
  await sees("a whole number from 1 to");
  await press("\x15", "40\r");
  await until(() => config().defaults.bash_seconds === 40);
  await chooses("40");
});

test("Right opens the view of a plugin, which is also in the menu, and each one has its way back", async () => {
  await go("plugins");
  while (!chosen().includes("Wiki")) await press(DOWN);
  expect(chosen()).toContain("● on ›");
  await sees("Right opens its options");
  await press(RIGHT);
  await title("Settings › Plugins › Wiki");
  await chooses("Open pages in");
  await press("\r");
  for (const mode of ["Preview", "Live preview", "Source"]) await sees(mode);
  await press(ESCAPE);
  await press(LEFT);
  await title("Settings › Plugins");
  await chooses("Wiki");
  await terminal.click("Right opens its options");
  await title("Settings › Plugins › Wiki");
  await press(ESCAPE, ESCAPE);
  while (!shown().startsWith(" Settings › Wiki")) await press(DOWN);
  await press(RIGHT);
  await chooses("Open pages in");
  await press(LEFT);
  await title("Settings › Wiki");
  await chooses("Wiki");
  expect(shown()).not.toContain("Sentry"); // it is off, and has options
  await go("plugins");
  while (!chosen().includes("Sentry")) await press(DOWN);
  await press(RIGHT);
  await title("Settings › Plugins › Sentry");
});

test("what was written and the conversation are there on the way back, and what arrives does not break anything", async () => {
  for (let i = 0; i < 3; i++) await press(ESCAPE);
  await press("a draft", "\x14");
  await title("Settings › Profile");
  await press("\r");
  while (!chosen().includes("About you")) await press(DOWN);
  await press("\r", "half of it");
  provider.answers = ["the answer that arrived"];
  await say(guri, "@guri a question");
  guri.onNotice(guri.channelId("terminal"), "something happened");
  await sees("something happened");
  await client(guri).login("emilia", "a new pass word").then((other) => other.ask("PATCH /agents/emilia", { color: "red" }));
  await sees("half of it");
  expect(shown()).not.toContain("the answer that arrived");
  expect(shown()).not.toContain("a draft");
  await until(() => terminal.output.includes("notify;guri answered in #terminal"), "the conversation is behind the settings, so it notifies");
  const unseen = () => guri.call("GET /channels", {}, { person: "emilia" }).find(({ name }) => name === "#terminal").unseen;
  expect(unseen()).toBeGreaterThan(0);
  await press(ESCAPE);
  await sees("● #ff0000");
  await press(ESCAPE, ESCAPE);
  await sees("the answer that arrived");
  await sees("a draft");
  await until(() => unseen() === 0, "it was seen");
  await press("\x05\x15");
});

test("a change in the code opens them again where they were", async () => {
  await go("team");
  await press(DOWN, "\r");
  await title("Settings › Team › helper");
  const path = join(terminal.code, "plugins", "tui", "settings.js");
  writeFileSync(path, readFileSync(path, "utf8").replace('"Settings"', '"SETTINGS"'));
  await title("SETTINGS › Team › helper");
  await press(ESCAPE);
  await chooses("helper");
  await press(ESCAPE, ESCAPE);
}, 10_000);

test("it fits at any width, also with many agents", async () => {
  for (let i = 0; i < 40; i++) guri.saveAgent({ name: `worker-with-quite-a-long-name-${i}`, model: "sonnet", password: null });
  for (const [columns, height] of [[130, 30], [80, 24], [36, 20], [36, 8]]) {
    await resize(columns, height);
    const fits = () => {
      expect(rows.size).toBe(height);
      for (const row of rows.values()) expect(Bun.stringWidth(plain(row)), plain(row)).toBeLessThanOrEqual(columns);
      const seen = shown().split("\n");
      if (columns > 64) for (const row of seen.slice(2, seen.lastIndexOf(""))) expect(row[19], row).toBe("│");
    };
    for (const section of ["profile", "accounts", "notifications", "team", "@guri", "plugins", "advanced"]) {
      await press(`/settings ${section}\r`, DOWN);
      await until(() => chosen());
      fits();
      await press(UP, UP); // the last one is seen whole
      await until(() => chosen());
      fits();
      await press("\r");
      fits();
      await press(ESCAPE);
      if (columns < 64) await until(() => !shown().includes("This guri"));
      if (columns > 64) expect(shown()).toContain("This guri");
      while (shown().split("\n")[0].includes("SETTINGS")) await press(ESCAPE);
    }
  }
}, 120_000);

test("logging out here closes the screen", async () => {
  await resize(80, 40);
  await press("/settings profile\r", UP);
  await chooses("Log out");
  await press("\r", UP, "\r");
  expect(await terminal.screen.exited).toBe(0);
  expect(guri.sessions.list("emilia").filter(({ device }) => device.startsWith("a terminal"))).toEqual([]);
}, 10_000);
