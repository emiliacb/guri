import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop, createSecrets } from "../desktop.js";
import { MARKDOWN } from "../markdown.js";
import { PASSWORD, createGateway, provider, say, settle, until } from "../setup.js";

const guri = createGateway();
const desktop = createDesktop(guri);
const { key, press, sees, shown, said, text, write } = desktop;

beforeAll(async () => {
  for (const path of ["terminal/trip", "sales"]) guri.create(path, "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  guri.config.channels["/"].bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  provider.answers = [MARKDOWN];
  await say(guri, "@guri show me the plan");
  await desktop.open();
});
afterAll(() => desktop.stop());

test("a wrong password says so, and the right one opens the channels", async () => {
  await sees("Log in to guri");
  await desktop.login("wrong");
  await until(() => desktop.focus() === "password" && !text());
  expect(desktop.secrets.kept.size).toBe(0);
  await Bun.sleep(1_000); // the gateway does not take another one before
  await write(PASSWORD);
  await key("enter");
  await sees("No channel is open");
  for (const name of ["Channels", "sales", "Direct messages", "ana", "helper"]) expect(shown()).toContain(name);
});

test("the session is in the keychain, and the next window opens with it", async () => {
  const [token] = desktop.secrets.kept.values();
  const other = createDesktop(guri, desktop.secrets);
  await other.open();
  await other.sees("No channel is open");
  expect(token).toBeString();
  expect(JSON.stringify([other.sent, desktop.sent])).not.toContain(token);
  await other.stop();
});

test("a session that was closed asks for the password, and is forgotten", async () => {
  const secrets = createSecrets();
  await secrets.set({ name: [...desktop.secrets.kept.keys()][0], value: "an old one" });
  const other = createDesktop(guri, secrets);
  await other.open();
  await other.sees("Your session was closed");
  expect(secrets.kept.size).toBe(0);
  await other.stop();
});

test("what nobody wrote at that moment says so", async () => {
  await press("#sales");
  const channel = guri.channelId("sales");
  guri.dispatch({ channel, author: "emilia", content: { text: "@guri say what is new", asked: true } });
  await sees("automatic");
});

test("a click opens a channel, with its Markdown", async () => {
  await press("#terminal");
  await sees("The plan");
  expect(shown()).toContain("code with  spaces");
  expect(shown()).toContain("trip");
  expect(desktop.focus()).toBe("draft");
  expect(said("title")).toBe("#terminal");
});

test("who is in a channel inside, and what was said last there, are in its card", async () => {
  const trip = guri.channelId("terminal/trip");
  guri.dispatch({ channel: trip, author: "ana", content: { text: "we **leave** at nine" } });
  guri.dispatch({ channel: guri.channelId("terminal"), author: "emilia", content: { text: "opened a channel", child: trip } });
  await sees("ana: we leave at nine");
  expect(shown()).toContain("1 message · ");
});

test("the buttons of the sidebars are the first and the last of the header, also when they are hidden", async () => {
  const labels = () => { const { in: all } = desktop.nodes().find((node) => node.key === "header"); return [all[0].label, all.at(-1).label]; };
  for (const [now, next] of [["Hide", "Show"], ["Show", "Hide"]]) {
    expect(labels()).toEqual([`${now} the left sidebar`, `${now} the right sidebar`]);
    for (const where of ["left", "right"]) await press(`${now} the ${where} sidebar`);
    await until(() => labels().every((label) => label.startsWith(next)));
  }
});

test("in a narrow window the right sidebar is over the conversation until Escape", async () => {
  const isSeen = () => desktop.nodes().some((node) => node.label === "Hide the right sidebar");
  await desktop.hear({ width: 1000 });
  await until(() => !isSeen());
  await press("Show the right sidebar");
  await until(isSeen);
  await key("escape");
  await until(() => !isSeen());
  await desktop.hear({ width: 1440 });
  await until(isSeen);
});

test("Enter sends, and what the agent does is seen until it answers", async () => {
  let answer;
  provider.answers = [new Promise((done) => { answer = done; })];
  await write("@guri work");
  await key("enter");
  await sees("Thinking");
  expect(text()).toBe("");
  answer("it is done");
  await sees("it is done");
  await until(() => !shown().includes("Thinking"));
});

test("Stop ends the work, with a click and with Escape", async () => {
  for (const stop of [() => press("Stop"), () => key("escape")]) {
    provider.answers = [new Promise(() => {})];
    await write("@guri work more");
    await key("enter");
    await sees("Thinking");
    await stop();
    await until(() => provider.signal.aborted);
    await until(() => !shown().includes("Thinking"));
  }
  await settle(guri);
});

test("a name is completed, and the arrows are of the field when there is something in it", async () => {
  await write("hello @g");
  await sees("guri");
  await key("tab");
  expect(text()).toBe("hello @guri ");
  expect(await key("left")).toBe(false);
  await key("escape");
  desktop.state.window.write("draft", "");
  await desktop.hear({ typed: "draft", text: "", before: 0, n: 99 });
});

test("the arrows go to the channels, and Enter opens the chosen one", async () => {
  await key("left");
  await key("down");
  await key("enter");
  await until(() => said("title") !== "#terminal");
  expect(shown()).not.toContain("The plan");
});

test("the field over everything finds a channel, and creates one", async () => {
  await press("search");
  expect(desktop.focus()).toBe("find");
  await write("termi");
  await key("enter");
  await until(() => said("title") === "#terminal");
  await press("new channels");
  await write("garden");
  await sees("Create #garden");
  await key("enter");
  await until(() => said("title") === "#garden");
  expect(desktop.focus()).toBe("draft");
});

test("the menu of a channel gives it another name", async () => {
  await press("channel options");
  await press("Rename…");
  expect(desktop.focus()).toBe("small name");
  desktop.state.window.write("small name", "");
  await write("orchard");
  await key("enter");
  await sees("orchard");
});

test("an image is attached to what is written", async () => {
  desktop.image = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]).toString("base64");
  await desktop.hear({ act: ["attach"], files: ["/a/photo.png"] });
  await until(() => /\[image \w+\.jpg\]/.test(text()));
  await key("enter");
  await until(() => said("image"));
});

test("what waits for its image is not what another message says now", async () => {
  const { app, state } = desktop.state;
  const { call } = app;
  let upload;
  app.call = (path, input) => path === "POST /images" ? new Promise((done) => { upload = () => done({ text: "[image b.jpg]" }); }) : call(path, input);
  await write("not a change ");
  await desktop.hear({ act: ["attach"], files: ["/a/photo.png"] });
  await key("enter");
  state.editing = { id: 1, author: "emilia", channel: state.channel, versions: 1, text: "", draft: "" };
  upload();
  await until(() => text().includes("[image b.jpg]"));
  await Bun.sleep(50);
  expect(text()).toContain("not a change");
  state.editing = undefined;
  app.call = call;
  await desktop.hear({ typed: "draft", text: "", before: 0, n: 999 });
  desktop.state.window.write("draft", "");
});

test("what waits for its image is not sent to another channel", async () => {
  const { app } = desktop.state;
  const { call } = app;
  let upload;
  app.call = (path, input) => path === "POST /images" ? new Promise((done) => { upload = () => done({ text: "[image a.jpg]" }); }) : call(path, input);
  await write("only for you ");
  await desktop.hear({ act: ["attach"], files: ["/a/photo.png"] });
  await key("enter");
  await press("#sales");
  await until(() => said("title") === "#sales");
  upload();
  await until(() => text().includes("[image a.jpg]"));
  await Bun.sleep(50);
  expect(text()).toContain("only for you");
  expect(guri.find("m.content ->> '$.text' LIKE '%only for you%'")).toEqual([]);
  app.call = call;
  await desktop.hear({ typed: "draft", text: "", before: 0, n: 999 });
  desktop.state.window.write("draft", "");
});

test("the account that an agent needs is asked for in a dialog, and never written in the channel", async () => {
  await guri.connect("emilia", "mine", null);
  await write("@helper hello");
  await key("enter");
  await sees("get a token");
  expect(desktop.focus()).toBe("form 0");
  provider.answers = ["with your account"];
  await write("token-1");
  await key("enter");
  await sees("with your account");
  expect(guri.find("m.content ->> '$.text' LIKE '%token-1%'")).toEqual([]);
});

test("a notification that is clicked opens its channel", async () => {
  const channel = guri.channelId("sales");
  desktop.state.app.onNotify({ channel, title: "ana wrote in #sales", text: "hello" });
  expect(said("notify")).toEqual({ id: String(channel), title: "ana wrote in #sales", text: "hello" });
  await desktop.hear({ act: ["told", channel] });
  expect([said("front"), desktop.state.state.channel]).toEqual([true, channel]);
});

test("what waits for its image is never taken as the secret that is asked for meanwhile", async () => {
  const { app } = desktop.state;
  const { call } = app;
  let upload;
  app.call = (path, input) => path === "POST /images" ? new Promise((done) => { upload = () => done({ text: "[image c.jpg]" }); }) : call(path, input);
  await press("#sales");
  await guri.connect("emilia", "mine", null);
  await write("not a secret ");
  await desktop.hear({ act: ["attach"], files: ["/a/photo.png"] });
  await key("enter");
  await desktop.hear({ act: ["say", "@helper hello"] });
  await sees("get a token");
  upload();
  await until(() => text("draft").includes("[image c.jpg]"));
  await Bun.sleep(50);
  expect(text("draft")).toContain("not a secret");
  expect(shown()).toContain("get a token");
  await key("escape");
  app.call = call;
  desktop.state.window.write("draft", "");
  await desktop.hear({ typed: "draft", text: "", before: 0, n: 999 });
});

test("a notification does not take the keys from a dialog that asks for a secret", async () => {
  await press("#sales");
  await guri.connect("emilia", "mine", null);
  await write("@helper hello");
  await key("enter");
  await sees("get a token");
  await desktop.hear({ act: ["told", guri.channelId("@guri")] });
  await write("token-3");
  expect([desktop.state.state.channel, desktop.focus(), desktop.text("draft")]).toEqual([guri.channelId("sales"), "form 0", ""]);
  await key("escape");
});

test("a session that is closed leaves nothing of what was being written", async () => {
  const other = createDesktop(guri);
  await other.open();
  await other.login();
  await other.press("#sales");
  await guri.connect("emilia", "mine", null);
  await other.write("@helper hello");
  await other.key("enter");
  await other.sees("get a token");
  await other.write("token-2");
  other.state.app.quit();
  await other.sees("Log in to guri");
  expect(other.text("form 0")).toBe("");
  expect(other.state.window.field("form 0").text).toBe("");
});

test("to log out closes the session, and goes back to the door", async () => {
  await press("me");
  await press("Log out");
  await sees("Log in to guri");
  expect(desktop.secrets.kept.size).toBe(0);
});
