import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { keep } from "../../src/pictures.js";
import { createDesktop, createSecrets } from "../desktop.js";
import { MARKDOWN } from "../markdown.js";
import { PASSWORD, createGateway, provider, say, settle, until } from "../setup.js";

const guri = createGateway();
const desktop = createDesktop(guri);
const { key, press, sees, shown, said, text, write } = desktop;

beforeAll(async () => {
  for (const path of ["terminal/trip", "sales"]) guri.create(path, "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  guri.config.defaults.bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  provider.answers = [MARKDOWN];
  await say(guri, "@guri show me the plan");
  await desktop.open();
});
afterAll(() => desktop.stop());

test("a wrong password says so, and the right one opens the channels", async () => {
  await sees("Log in to guri");
  await desktop.login("wrong");
  await sees("Wrong username or password");
  expect(desktop.focus()).toBe("password");
  expect(desktop.secrets.kept.size).toBe(0);
  await Bun.sleep(1_000); // the gateway does not take another one before
  await write(PASSWORD);
  await key("enter");
  await desktop.isHome();
  for (const name of ["Channels", "sales", "Direct messages", "ana", "helper"]) expect(shown()).toContain(name);
});

test("the session is in the keychain, and the next window opens with it", async () => {
  const [token] = desktop.secrets.kept.values();
  const other = createDesktop(guri, desktop.secrets);
  await other.open();
  await other.isHome();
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
  expect(said("end")).toBeUndefined();
  await press("#terminal");
  expect(said("end")).toBe(`thread ${guri.channelId("terminal")}`); // it is open already, so it goes to what was said last
});

test("a channel inside is a row with its name below the message that opened it, and a press opens it", async () => {
  const trip = guri.channelId("terminal/trip");
  guri.dispatch({ channel: guri.channelId("terminal"), author: "emilia", content: { text: "opened a channel", child: trip } });
  const row = await until(() => desktop.nodes().find((node) => node.do?.[0] === "opened" && node.do[2] === trip));
  expect(row.in[0].in[0].s).toBe("trip");
  await press(row.key);
  await until(() => said("title") === "#terminal/trip", () => said("title"));
  await press("#terminal");
});

test("a message after another of the same person says its time only with the mouse over it", async () => {
  await press("#sales");
  for (const words of ["one", "two"]) guri.dispatch({ channel: guri.channelId("sales"), author: "ana", content: { text: words } });
  await sees("two");
  expect(desktop.nodes().filter(({ hovered, s }) => hovered && /^\d\d:\d\d$/.test(s))).toHaveLength(1);
  await press("#terminal");
});

test("the old messages are drawn when the person gets near them", async () => {
  guri.create("long", "emilia");
  for (let i = 0; i < 170; i++) guri.dispatch({ channel: guri.channelId("long"), author: "ana", content: { text: `line ${i}.` } });
  await press("#long");
  await sees("line 169.");
  expect(shown()).not.toContain("line 0.");
  await desktop.hear({ act: desktop.nodes().find(({ early }) => early).early });
  await sees("line 0.");
  expect(desktop.nodes().some(({ early }) => early)).toBe(false);
  await press("#terminal");
});

test("the message of a person stays at the top, and what it does when small goes to it", async () => {
  const asked = desktop.nodes().find(({ stays }) => stays);
  expect(asked.stays.face.label).toBe("emilia: @Guri show me the plan");
  await desktop.hear({ act: asked.stays.do });
  expect(said("center")).toBe(asked.key);
});

test("Enter sends, and what the agent does is seen until it answers", async () => {
  let answer;
  provider.at = { terminal: [new Promise((done) => { answer = done; })] }; // #sales has a turn to answer too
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
    provider.at = { terminal: [new Promise(() => {})] };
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
  await sees("@Guri");
  await key("tab");
  expect(text()).toBe("hello @Guri ");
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
  expect(desktop.focus()).toBe("searched");
  await write("termi");
  await key("enter");
  await until(() => said("title") === "#terminal");
  await press("more channels");
  await press("New channel");
  await write("garden");
  await sees("Create #garden");
  await key("enter");
  await until(() => said("title") === "#garden");
  expect(desktop.focus()).toBe("draft");
});

test("the menu of a channel gives it another name", async () => {
  await press("channel options");
  await press("Rename");
  expect(desktop.focus()).toBe("small name");
  desktop.state.window.write("small name", "");
  await write("orchard");
  await key("enter");
  await sees("orchard");
});

test("an image is attached to what is written", async () => {
  desktop.image = Buffer.from("ffd8ffc0000b08001e005a01011100", "hex").toString("base64"); // it only says that it is 90 x 30
  await desktop.hear({ act: ["attach"], files: ["/a/photo.png"] });
  await until(() => /\[image \w+\.jpg\]/.test(text()));
  await key("enter");
  await until(() => said("image"));
  expect(said("data")).toBe(desktop.image);
  expect(desktop.nodes().find(({ t, name }) => t === "image" && name === said("image"))).toMatchObject({ maxw: 90, maxh: 30, radius: 30 / 3.5, fill: "hover" });
});

test("in the Linux of Windows, a file that Linux does not see, and one that Windows did not mark, say what to do", async () => {
  process.env.WSL_DISTRO_NAME = "guri";
  try {
    await desktop.hear({ act: ["attach"], files: ["\\\\server\\share\\photo.png"] });
    await sees("Copy it to one first");
  } finally { delete process.env.WSL_DISTRO_NAME; }
  await desktop.hear({ act: ["unmarked", "invoice.exe"] });
  await sees("Windows will not warn you before it opens invoice.exe");
  await desktop.hear({ act: ["quiet"] });
});

test("an image that the gateway does not give is drawn as one that cannot be read", async () => {
  desktop.image = Buffer.from("ffd8ffc0000b08001e005b01011100", "hex").toString("base64");
  const real = spyOn(globalThis, "fetch").mockImplementation(async () => new Response("", { status: 404 }));
  const before = said("image");
  try {
    guri.send(await keep(guri.images, desktop.image), { channel: desktop.app.state.channel, author: "emilia" });
    await until(() => said("image") !== before);
    expect(said("data")).toBe("");
  } finally { real.mockRestore(); }
});

test("what waits for its image is not sent to another channel", async () => {
  const { app } = desktop;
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

test("what waits for an image that fails is not sent without it, and the error is said", async () => {
  const { app } = desktop;
  const { call } = app;
  let fail;
  app.call = (path, input) => path === "POST /images" ? new Promise((_, no) => { fail = () => no(new Error("the image is too large")); }) : call(path, input);
  await write("look at this");
  await desktop.hear({ act: ["attach"], files: ["/a/photo.png"] });
  await key("enter");
  fail();
  await sees("the image is too large");
  await Bun.sleep(50);
  expect(text()).toBe("look at this");
  app.call = call;
  await key("enter");
  await until(() => guri.find("m.content ->> '$.text' = 'look at this'").length);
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
  desktop.app.onNotify({ channel, title: "ana wrote in #sales", text: "hello" });
  expect(said("notify")).toMatchObject({ title: "ana wrote in #sales", text: "hello" });
  await desktop.hear({ act: ["told", Number(said("notify").id)] });
  expect([said("front"), desktop.app.state.channel]).toEqual([true, channel]);
});

test("what waits for its image is never taken as the secret that is asked for meanwhile", async () => {
  const { app } = desktop;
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
  expect([desktop.app.state.channel, desktop.focus(), desktop.text("draft")]).toEqual([guri.channelId("sales"), "form 0", ""]);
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
  other.app.quit();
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
