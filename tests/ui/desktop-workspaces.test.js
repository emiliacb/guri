/** Changing between two gateways in the window. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createDesktop } from "../desktop.js";
import { PASSWORD, client, createData, createGateway, until } from "../setup.js";
import { createWorkspaces } from "../../src/workspaces.js";

const [one, two] = [createGateway(createData()), createGateway(createData())];
const desktop = createDesktop(one);
const { press, sees, shown, write, nodes, said } = desktop;
const menu = async () => { await desktop.hear({ act: ["me"] }); };
const close = () => desktop.hear({ act: ["menu", "close"] });
/** The workspaces in the menu of the person, as they are said. */
async function listed() {
  await menu();
  const found = nodes().filter(({ role, checked }) => role === "menuitem" && checked !== undefined).map(({ label, checked }) => `${label}${checked ? " in front" : ""}`);
  await close();
  return found;
}
const hasMark = () => nodes().some(({ key: one }) => one === "calls of others");
async function go(name) {
  await menu();
  await desktop.hear({ act: nodes().find(({ role, label }) => role === "menuitem" && label.startsWith(name)).do });
}
async function add(address) {
  await menu();
  await press("Add a workspace");
  expect(nodes().filter(({ t }) => t === "field").map(({ key }) => key).filter((key) => key.startsWith("form"))).toEqual(["form 0"]);
  await desktop.hear({ typed: "form 0", text: address, before: address.length, n: 1 });
  await desktop.hear({ act: ["form", "save"] });
}
const workspaces = createWorkspaces(one.dir, desktop.secrets, "desktop");
/** What can be done with one, in the menu of its row. */
async function choose(name, ...options) {
  await menu();
  await desktop.hear({ act: nodes().find(({ role, label }) => role === "menuitem" && label.startsWith(name)).alt });
  for (const option of options) await press(option);
}
/** It takes the connection and never answers. */
const silent = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 0, fetch: () => new Promise(() => {}) });
const opened = (address) => desktop.state.open?.get(address)?.app;
const buttons = () => nodes().filter(({ role }) => role === "button").map(({ label }) => label);

setDefaultTimeout(60_000);

beforeAll(async () => {
  one.create("kitchen", "emilia");
  two.create("garden", "ana");
  await (await client(two).login("emilia")).ask("PUT /name", { name: "Office" });
  await desktop.open();
  await desktop.login();
  await sees("kitchen");
});
afterAll(() => {
  desktop.stop();
  desktop.close();
  silent.stop(true);
  one.close();
  two.close();
});

test("with one the menu only adds another, and with two it goes to each one, as Cmd with its number does", async () => {
  expect(await listed()).toEqual([]);
  await write("half written");
  await add(two.url);
  await sees("Log in to Office");
  await desktop.login(PASSWORD, "ana");
  await sees("garden");
  expect(shown()).not.toContain("kitchen");
  expect(desktop.text("draft")).toBe("");
  expect(await listed()).toEqual(["This computer", "Office in front"]);
  await desktop.hear({ act: said("keys")["cmd+1"] });
  await sees("kitchen");
  expect(desktop.text("draft")).toBe("half written");
  await go("Office");
  await sees("garden");
});

test("it opens again where it was", async () => {
  desktop.state = {};
  desktop.stop();
  await desktop.open();
  await sees("garden");
  expect(shown()).not.toContain("kitchen");
});

test("one that is opened while it is still getting in has only one connection", async () => {
  desktop.stop();
  desktop.state = {};
  const before = one.screens("emilia").length;
  await desktop.open();
  await desktop.hear({ act: ["nth workspace", 0] });
  await sees("kitchen");
  await Bun.sleep(300);
  expect(one.screens("emilia")).toHaveLength(before + 1);
  await go("Office");
  await sees("garden");
});

test("the name of the person has a mark when something in another one notifies them, and the menu says in which one", async () => {
  await until(() => desktop.state.open.size === 2 && [...desktop.state.open.values()].every(({ app }) => app.state.token), "both listen");
  expect(hasMark()).toBe(false);
  const channel = one.enter("terminal", "ana");
  one.send("nothing for anybody", { channel, author: "ana" });
  await until(() => [...desktop.state.open.values()].some(({ app }) => app.unseen(channel)), "it is new");
  expect(hasMark()).toBe(false);
  one.send("@emilia look", { channel, author: "ana" });
  await until(hasMark, "the mark");
  expect((await listed())[0]).toBe("This computer, something for you");
});

test("a notification of the other one says its name, and a click on it goes there", async () => {
  const id = one.enter("kitchen", "emilia");
  const { app } = desktop.state.open.get(workspaces.list()[0].address);
  app.onNotify({ channel: id, title: "ana wrote", text: "look" });
  const notify = said("notify");
  app.onNotify({ channel: id, title: "ana wrote", text: "again" });
  expect(said("notify").id).toBe(notify.id); // it takes the place of the one before
  expect(notify.title).toBe("This computer: ana wrote");
  await desktop.hear({ act: ["told", Number(notify.id)] });
  await until(() => desktop.app.state.channel === id, "the channel of the notification");
  expect((await listed())[0]).toBe("This computer in front");
});

test("the menu of a row moves its workspace, and the one of the person only has the list and how to add another", async () => {
  await menu();
  expect(nodes().filter(({ role }) => role === "menuitem").map(({ label }) => label)).toEqual(["This computer", "Office", "Add a workspace", "Log out"]);
  await close();
  await choose("This computer", "Move", "After Office");
  expect(await listed()).toEqual(["Office", "This computer in front"]);
  await choose("Office", "Move", "After This computer");
  expect(await listed()).toEqual(["This computer in front", "Office"]);
});

test("what could not be sent goes back to the draft of its own workspace, and never to the one that is in front now", async () => {
  await sees("kitchen");
  const [{ address }] = workspaces.list();
  const app = opened(address);
  const { call, send } = app;
  const [image, sent] = [Promise.withResolvers(), Promise.withResolvers()];
  await desktop.hear({ act: ["center", undefined] });
  await write("not sent");
  app.send = () => sent.promise;
  await desktop.key("enter");
  await until(() => desktop.text("draft") === "", "it is sent");
  app.call = (route, input) => route === "POST /images" ? image.promise : call(route, input);
  desktop.image = "data:image/png;base64,iVBORw0KGgo=";
  await desktop.hear({ act: ["attach"], files: ["/tmp/a.png"] });
  await write("with an image");
  await desktop.key("enter"); // it waits for the image
  await go("Office");
  await sees("garden");
  await write("for the office");
  image.resolve({ text: "![[image 1]]" });
  sent.resolve(false);
  await Bun.sleep(50);
  expect(desktop.text("draft")).toBe("for the office");
  Object.assign(app, { call, send });
  await go("This computer");
  await sees("kitchen");
  for (const text of ["not sent", "![[image 1]]", "with an image"]) expect(desktop.text("draft")).toContain(text);
  await write(" and more");
  await go("Office");
  expect(desktop.text("draft")).toBe("for the office");
  await go("This computer");
});

test("what came back and had arrived leaves the draft of a workspace that is not in front, unless it changed", async () => {
  await sees("kitchen");
  const [{ address }] = workspaces.list();
  const put = (text) => desktop.state.window.write("draft", text);
  for (const [now, left] of [["in doubt", ""], ["in doubt and more", "in doubt and more"]]) {
    put(now);
    await go("Office");
    await sees("garden");
    put("in doubt");
    opened(address).onArrived({ text: "in doubt" });
    expect(desktop.text("draft")).toBe("in doubt"); // the one of the office
    put("");
    await go("This computer");
    await sees("kitchen");
    expect(desktop.text("draft")).toBe(left);
  }
  put("");
});

test("one that takes its time says at once that it is being opened, and has nowhere to write a password", async () => {
  workspaces.put({ name: "Old laptop", address: silent.url.origin, person: "emilia" });
  await workspaces.session(silent.url.origin).keep("a token");
  await menu();
  void desktop.hear({ act: nodes().find(({ label }) => label === "Old laptop").do });
  await sees("Opening Old laptop…");
  expect(shown()).not.toContain("kitchen");
  expect(nodes().some(({ t }) => t === "field")).toBe(false);
  await until(() => shown().includes("Old laptop does not answer"), () => shown(), 8_000);
  expect(buttons()).toEqual(["Retry"]);
  await press("Retry");
  await sees("Opening Old laptop…");
  await desktop.hear({ act: ["nth workspace", 1] });
  await sees("garden");
});

test("without a network it says that, and not that the other one does not answer", async () => {
  workspaces.put({ name: "Attic", address: "https://nobody.invalid", person: "emilia" });
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
  try {
    await go("Attic");
    await sees("You have no internet connection");
    expect(buttons()).toEqual(["Retry"]);
  } finally { delete navigator.onLine; }
  await desktop.hear({ act: ["nth workspace", 1] });
  await sees("garden");
  await choose("Attic", "Leave", "Leave");
  await until(() => !workspaces.list().some(({ name }) => name === "Attic"), "it is not in the list");
});

test("one behind a proxy that has no gateway does not answer, and keeps its session", async () => {
  let answer = () => new Response("<h1>Bad gateway</h1>", { status: 502 });
  const proxy = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (request) => answer(new URL(request.url).pathname) });
  const address = proxy.url.origin;
  workspaces.put({ name: "Proxy", address, person: "emilia" });
  await workspaces.session(address).keep("a token");
  for (const next of [() => new Response("<h1>Hello</h1>"), (path) => path === "/health" ? Response.json({ ok: true, name: "Proxy" }) : new Response("", { status: 502 })]) {
    await go("Proxy");
    await sees("Proxy does not answer");
    expect(buttons()).toEqual(["Retry"]);
    answer = next;
    await press("Retry");
    await until(() => buttons().join() === "Retry", () => shown());
    expect(nodes().some(({ t }) => t === "field")).toBe(false);
    await desktop.hear({ act: ["nth workspace", 1] });
    await sees("garden");
  }
  expect(await workspaces.session(address).read()).toBe("a token");
  await choose("Proxy", "Leave", "Leave");
  await until(() => !workspaces.list().some(({ name }) => name === "Proxy"), "it is not in the list");
  proxy.stop(true);
});

test("one that is left and opened again while it connects is drawn once", async () => {
  const { promise: ready, resolve } = Promise.withResolvers();
  const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 0, async fetch(request) {
    const { pathname, search } = new URL(request.url);
    if (pathname === "/health") return Response.json({ ok: true, name: "Slow" });
    if (pathname === "/events") await ready;
    const { status, body, headers } = await fetch(two.url + pathname + search, { method: request.method, headers: { authorization: request.headers.get("authorization") ?? "" }, body: request.method === "GET" ? undefined : await request.text(), signal: request.signal });
    const named = body?.pipeThrough(new TextDecoderStream()).pipeThrough(new TransformStream({ transform: (part, on) => on.enqueue(part.replaceAll('"name":"Office"', '"name":"Slow"')) })).pipeThrough(new TextEncoderStream()); // it is another workspace, and not the office
    return new Response(named, { status, headers: { "content-type": headers.get("content-type") } });
  } });
  const address = slow.url.origin;
  workspaces.put({ name: "Slow", address, person: "ana" });
  await workspaces.session(address).keep((await two.sessions.open({ name: "ana", password: PASSWORD })).token);
  const place = workspaces.list().findIndex((one) => one.address === address);
  void desktop.hear({ act: ["nth workspace", place] });
  await until(() => opened(address), "it connects");
  let drawn = 0;
  Object.defineProperty(opened(address), "onGoal", { configurable: true, get: () => undefined, set() { drawn++; } });
  await desktop.hear({ act: ["nth workspace", 0] });
  await sees("kitchen");
  void desktop.hear({ act: ["nth workspace", place] });
  await sees("Opening Slow…");
  resolve();
  await sees("garden");
  await Bun.sleep(100);
  expect(drawn).toBe(1);
  await go("Office");
  await sees("garden");
  await choose("Slow", "Leave", "Leave");
  await until(() => !workspaces.list().some(({ name }) => name === "Slow"), "it is not in the list");
  slow.stop(true);
});

test("at the start one that never answers does not stop the others", async () => {
  desktop.stop();
  desktop.state = {};
  workspaces.toFront(silent.url.origin);
  const opening = desktop.open();
  await until(() => opened(two.url)?.state.token, "the other one listens");
  expect(shown()).toContain("Opening Old laptop…");
  await desktop.hear({ act: ["nth workspace", 0] });
  await sees("kitchen");
  await opening;
  expect(shown()).toContain("kitchen");
  await until(async () => (await listed())[2] === "Old laptop, Does not answer", async () => (await listed()).join(), 8_000);
  await choose("Old laptop", "Leave", "Leave");
  await until(() => workspaces.list().length === 2, "it is not in the list");
  await sees("kitchen");
});

test("a notification opens nothing if the person went somewhere else meanwhile, or left its workspace", async () => {
  const [{ address }] = workspaces.list();
  const channel = two.enter("garden", "ana");
  const other = two.enter("terminal", "ana");
  opened(two.url).onNotify({ channel: other, title: "bea wrote", text: "look" });
  const told = ["told", Number(said("notify").id)];
  await go("Office");
  await until(() => opened(two.url).state.channel !== undefined);
  const before = opened(address).state.channel;
  await go("This computer");
  void desktop.hear({ act: told });
  void desktop.hear({ act: ["nth workspace", 0] });
  await sees("kitchen");
  await Bun.sleep(100);
  expect(desktop.app.state.channel).toBe(before);
  expect(channel).not.toBe(other);
  opened(address).onNotify({ channel: before, title: "one", text: "more" });
  workspaces.put({ name: "Gone", address: "http://127.0.0.1:1", person: "emilia" });
  desktop.state.told.push({ address: "http://127.0.0.1:1", channel: 1 });
  const ticket = -desktop.state.told.length;
  await choose("Gone", "Leave", "Leave");
  await until(() => workspaces.list().length === 2, "it is not in the list");
  await desktop.hear({ act: ["told", ticket] });
  expect(shown()).toContain("kitchen");
  expect(workspaces.list()).toHaveLength(2);
});

test("a name that changes in its gateway changes here, in front or not, and stays when the person comes back", async () => {
  await sees("kitchen");
  const ana = await client(two).login("emilia");
  await ana.ask("PUT /name", { name: "Harbor" });
  await until(async () => (await listed())[1] === "Harbor", async () => (await listed()).join());
  await go("Harbor");
  await sees("garden");
  await until(() => said("title").endsWith("Harbor"), () => said("title"));
  await ana.ask("PUT /name", { name: "Pier" });
  await until(async () => (await listed())[1] === "Pier in front", async () => (await listed()).join());
  await until(() => said("title").endsWith("Pier"), () => said("title"));
  await go("This computer");
  await sees("kitchen");
  await go("Pier");
  await sees("garden");
  expect((await listed())[1]).toBe("Pier in front");
  await ana.ask("PUT /name", { name: "" });
  await until(async () => /^This computer \d+ in front$/.test((await listed())[1]), async () => (await listed()).join());
  await ana.ask("PUT /name", { name: "Office" });
  await until(async () => (await listed())[1] === "Office in front", async () => (await listed()).join());
  await go("This computer");
  await sees("kitchen");
});

test("an invitation opens its door, and takes the place of the session that was there only when somebody logs in with it", async () => {
  const three = createGateway(createData());
  three.create("attic", "emilia");
  const emilia = await client(three).login("emilia");
  await emilia.ask("PUT /name", { name: "Loft" });
  const invite = async (name) => (await emilia.ask("POST /invites", { name })).link;
  await add(await invite("bea"));
  await sees("Welcome to Loft");
  await desktop.login("a new password", "bea");
  await sees("What are we working on?");
  expect(desktop.app.state.person).toBe("bea");
  await write("for the loft");
  await go("This computer");
  await sees("kitchen");
  await add(`${three.url}/#invite=${"x".repeat(43)}`);
  await sees("Welcome to Loft"); // it can be one that was used by the person who has it
  await desktop.login("a new password", "zoe");
  await sees("that invitation is not valid anymore");
  await desktop.hear({ act: said("keys").escape });
  await sees("What are we working on?");
  await go("This computer");
  await sees("kitchen");
  expect(await client(three, await workspaces.session(three.url).read()).status("GET /settings")).toBe(200);
  const link = await invite("leo");
  await add(link);
  await sees("Welcome to Loft");
  await desktop.hear({ act: said("keys").escape });
  await sees("What are we working on?");
  expect(desktop.app.state.person).toBe("bea");
  expect(desktop.text("draft")).toBe("for the loft");
  await go("This computer");
  await sees("kitchen");
  await add(link);
  await sees("Welcome to Loft");
  await press("Go to This computer");
  await sees("kitchen");
  expect(three.sessions.list("bea")).toHaveLength(1);
  await go("Loft");
  await sees("What are we working on?");
  expect(desktop.text("draft")).toBe("for the loft");
  await go("This computer");
  await sees("kitchen");
  await add(link);
  await sees("Welcome to Loft");
  desktop.stop();
  Object.assign(desktop.state.window, { speaks: 0, close() {} }); // the program is the one of other code, and another one takes its place
  await desktop.open();
  await sees("What are we working on?");
  expect(desktop.text("draft")).toBe("for the loft");
  await go("This computer");
  await sees("kitchen");
  await add(link);
  await sees("Welcome to Loft");
  await desktop.login("another password", "leo");
  await until(() => desktop.app?.state.person === "leo", "the new one is in");
  await until(() => !three.sessions.list("bea").length, "the session of before is closed");
  expect(desktop.text("draft")).toBe("");
  expect(await client(three, await workspaces.session(three.url).read()).status("GET /settings")).toBe(200);
  await choose("Loft", "Leave", "Leave");
  await sees("kitchen");
  three.close();
});

test("a session that ended is forgotten, and its row says that one has to log in, with the username there", async () => {
  two.sessions.close("ana", {});
  await until(async () => (await listed())[1] === "Office, Log in", async () => (await listed()).join());
  expect(await workspaces.session(two.url).read()).toBeNull();
  await go("Office");
  await sees("Log in to Office");
  expect(desktop.text("name")).toBe("ana");
  expect(desktop.focus()).toBe("password");
  await write(PASSWORD);
  await desktop.key("enter");
  await sees("garden");
  expect((await listed())[1]).toBe("Office in front");
});

test("one that another screen took out of the list still shows the others, and is not left again", async () => {
  const path = join(one.dir, "workspaces.json");
  const before = readFileSync(path, "utf8");
  const { list, ...more } = JSON.parse(before);
  writeFileSync(path, JSON.stringify({ ...more, list: list.slice(0, 1) }));
  expect(await listed()).toEqual([expect.stringMatching(/^This computer/)]);
  await desktop.hear({ act: ["leave workspace"] });
  await sees("garden");
  writeFileSync(path, before);
});

test("the one that is open is not added again, and leaving one closes its session and goes to the other", async () => {
  await add(two.url);
  await sees("This is the one that is open");
  await desktop.hear({ act: ["form", "cancel"] });
  const { token } = desktop.app.state;
  await choose("Office", "Leave");
  await sees("Leave Office?");
  await press("Leave");
  await sees("kitchen");
  await until(() => workspaces.list().length === 1, "it is not in the list");
  await until(async () => await client(two, token).status("GET /settings") === 401, "its session is closed");
  await until(async () => !(await listed()).length, "the menu has no list");
});

test("the door goes to another guri with its address or its invitation, whose code does not reach the one of this computer", async () => {
  const [here, server] = [createGateway(createData()), createGateway(createData())];
  const window = createDesktop(here);
  await window.open();
  await window.sees("Log in to");
  const link = `https://127.0.0.1:1/#invite=${"x".repeat(43)}`;
  await window.write(link);
  await window.sees("https://127.0.0.1:1 does not answer");
  expect(window.shown()).not.toContain("Welcome");
  await window.hear({ typed: "name", text: server.url, before: server.url.length, n: 2 });
  await window.press("Log in");
  await until(() => window.state.address === server.url, "the other one is in front");
  await window.sees("Log in to");
  await window.hear({ typed: "name", text: "", before: 0, n: 3 });
  await window.login();
  await window.sees("What are we working on?");
  window.stop();
  window.close();
  here.close();
  server.close();
});
