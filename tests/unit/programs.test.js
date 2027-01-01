/** The programs of the plugins as they are, each in its own process. The provider is a plugin that does what the last message says. */
import { afterAll, expect, test, spyOn } from "bun:test";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { connect } from "../../src/client.js";
import { openServices } from "../../src/gateway.js";
import { Fatal, Guri } from "../../src/guri.js";
import { PASSWORD, ROOT, addPlugin, client, close, createData, createGateway, createGuri, newPort, openGuri, turnOffMachine, until } from "../setup.js";

const SLOW = `import { appendFileSync, existsSync } from "node:fs";
import { Fatal } from "guri";
export async function answer(input, { signal, call, ...who }) {
  const [, word, ms] = JSON.stringify(input.messages.at(-1)).match(/(wait|hold|break|hang|run) (\\w+)/);
  const write = (what) => appendFileSync(who.dir + "/log", JSON.stringify({ what, ms, pid: process.pid, input, who, env: process.env.OTHER_KEY }) + "\\n");
  write("asked");
  signal.addEventListener("abort", () => write("stopped"));
  if (word === "break") throw new Fatal("it is broken");
  while (word === "hang");
  if (word === "run") await call("program/run", { command: ["sleep", ms], seconds: 60 });
  if (word === "wait") await Bun.sleep(Number(ms));
  while (word === "hold" && !existsSync(who.dir + "/" + ms)) await Bun.sleep(10);
  return { content: [{ type: "text", text: "answer " + ms }], stop: "end_turn" };
}`;
const guris = [];
afterAll(() => guris.forEach(close));

function createSlow() {
  const dir = newFolder();
  addPlugin(dir, "claude", SLOW, { about: { uses: ["program/run"] }, "provider/slow/ask": { function: "answer", help: "answers", models: ["slow"] } });
  addPlugin(dir, "other", "", { "provider/other/ask": { function: "answer", help: "answers", models: ["other"], secrets: ["OTHER_KEY"] } });
  close(createGuri(dir));
  return dir;
}
function openSlow() {
  const guri = new Guri(createSlow());
  guris.push(guri);
  return guri;
}
/** Makes the waits before trying again short, but enough for the program that died to be gone. @returns {number[]} what each one had to be */
function hurry(guri) {
  const waits = [];
  guri.bridges.pause = (ms) => { waits.push(ms); return Bun.sleep(200); };
  return waits;
}
const logOf = (dir, wanted) => existsSync(join(dir, "log")) ? readFileSync(join(dir, "log"), "utf8").split("\n").slice(0, -1).map((line) => JSON.parse(line)).filter(({ what }) => what === wanted) : [];
const write = (guri, text) => guri.send(text, { channel: "guri/emilia", author: "emilia" });
const answers = (guri) => guri.find("m.author = 'guri' AND m.content ->> '$.text' IS NOT NULL").map(({ content }) => content.text);
const isAlive = (pid) => { try { return process.kill(pid, 0); } catch { return false; } };

test("a provider gets what fits in JSON and the keys of nobody else, and an error that is useless to try again is not", async () => {
  process.env.OTHER_KEY = "SECRET";
  const guri = openSlow();
  write(guri, "break it");
  await until(() => answers(guri).length);
  delete process.env.OTHER_KEY;
  expect(answers(guri)).toEqual(["guri could not finish: it is broken"]);
  const [{ who, env, pid, input }, ...more] = logOf(guri.dir, "asked");
  expect(who).toEqual({ person: "emilia", starter: "emilia", holder: "emilia", bot: "guri", channel: guri.channelId("guri/emilia"), host: "near", wrote: true, dir: guri.dir, owner: "emilia" });
  expect([more, env, input.model, pid === process.pid]).toEqual([[], undefined, "slow", false]);
});

test("the included provider answers with the key of its path, and says when it is useless to try again", async () => {
  const { fetch } = globalThis;
  const guri = openGuri(newFolder());
  guris.push(guri);
  guri.keys["anthropic-api-key"] = "KEY";
  let status = 200;
  let sent;
  globalThis.fetch = async (url, options) => {
    if (options.unix) return fetch(url, options);
    sent = options.headers["x-api-key"];
    return Response.json({ content: [{ type: "text", text: "hi" }], stop_reason: "end_turn" }, { status });
  };
  const ask = () => guri.call("model/ask", { model: "sonnet", system: "", messages: [], tools: [], effort: "low", maxTokens: 10, seconds: 5 }, { person: "emilia" });
  try {
    expect(await ask()).toEqual({ content: [{ type: "text", text: "hi" }], stop: "end_turn" });
    expect(sent).toBe("KEY");
    status = 401;
    expect(await ask().catch((error) => error)).toBeInstanceOf(Fatal);
    status = 500;
    expect(await ask().catch((error) => error)).not.toBeInstanceOf(Fatal);
  } finally { globalThis.fetch = fetch; }
});

test("a stop that comes while the plugin still loads is not lost", async () => {
  const dir = createSlow();
  addPlugin(dir, "late", `import { writeFileSync } from "node:fs";
    writeFileSync(import.meta.dir + "/loading", "");
    await Bun.sleep(500);
    export const run = () => writeFileSync(import.meta.dir + "/ran", "");`, { about: { uses: ["program/run"] }, "late/run": { function: "run", help: "runs late" } });
  const guri = new Guri(dir);
  guris.push(guri);
  const stop = new AbortController();
  const asked = guri.call("late/run", {}, { person: "emilia", signal: stop.signal }).catch((error) => error.name);
  await until(() => existsSync(join(dir, "plugins", "late", "loading")));
  stop.abort();
  expect(await asked).toBe("AbortError");
  expect(existsSync(join(dir, "plugins", "late", "ran"))).toBe(false);
});

test("a stop reaches the provider, and when its program dies in the middle the bot asks again and answers once", async () => {
  const guri = openSlow();
  write(guri, "wait 60000");
  await until(() => logOf(guri.dir, "asked").length);
  guri.call("DELETE /channels/:channel/turn", { channel: "guri/emilia" }, { person: "emilia" });
  await until(() => logOf(guri.dir, "stopped").length);

  const notices = [];
  const waits = hurry(guri);
  guri.onNotice = (_, text) => notices.push(text);
  write(guri, "hold ready");
  const { pid } = await until(() => logOf(guri.dir, "asked")[1]);
  process.kill(pid, "SIGKILL");
  writeFileSync(join(guri.dir, "ready"), "");
  await until(() => answers(guri).includes("answer ready"), "the answer", 10_000);
  expect(answers(guri)).toEqual(["emilia stopped guri.", "answer ready"]);
  expect(waits).toEqual([5_000]);
  expect(notices).toEqual(["guri failed in guri/emilia, retrying: the program of the plugin claude stopped in the middle"]);
  expect(logOf(guri.dir, "asked").map((one) => one.pid === pid)).toEqual([true, true, false]);
}, 15_000);

test("what a program asked guri for ends with it, and with a stop", async () => {
  const guri = openSlow();
  const seconds = `7${process.pid}`; // the process id tells its program from the one of another run
  const isRunning = () => Bun.spawnSync(["pgrep", "-f", `sleep ${seconds}`]).stdout.length > 0;
  const again = Promise.withResolvers();
  guri.bridges.pause = () => again.promise;
  write(guri, `run ${seconds}`);
  await until(isRunning);
  process.kill(logOf(guri.dir, "asked")[0].pid, "SIGKILL");
  await until(() => !isRunning());
  again.resolve();
  await until(isRunning, "the bot asks again", 10_000);
  guri.call("DELETE /channels/:channel/turn", { channel: "guri/emilia" }, { person: "emilia" });
  await until(() => !isRunning());
}, 20_000);

test("a plugin asks guri only for what it says, for who asked it, and while it does it", async () => {
  const dir = createData();
  addPlugin(dir, "peek", "export const peek = ({ path, input }, { call }) => { globalThis.callOfPeek = call; return call(path, input); }; export const own = (_, who) => who; export const before = (input, { call }) => call(input.again ?? \"agent/place\", input);", {
    about: { title: "Peek", help: "Looks", uses: ["GET /channels", "GET /messages", "GET /paths", "POST /invites", "agent/wake"] },
    "POST /peek": { function: "peek", help: "asks", by: "member", params: ["path", "input?"] },
    "peek/own": { function: "own", help: "says who asked" },
    "GET /statuses": "peek",
    "PATCH /agents/:name/config": { function: "before", by: "member" }, // only of an admin without this
    "agent/place": "before",
  });
  const guri = createGateway(dir);
  guris.push(guri);
  const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
  await emilia.ask("POST /messages", { channel: "guri/emilia", text: "PRIVATE" });
  const peek = (who, path, input) => who.ask("POST /peek", { path, input });

  expect(await peek(ana, "GET /channels")).toEqual(await ana.ask("GET /channels"));
  expect(JSON.stringify(await peek(emilia, "GET /messages", { channel: "guri/emilia" }))).toContain("PRIVATE");
  await expect(peek(ana, "GET /messages", { channel: "guri/emilia" })).rejects.toMatchObject({ status: 403, message: "#guri/emilia is private" });
  const unsaid = ': write it in "uses", in the "about" of its plugin.json';
  for (const [path, why] of [["GET /agents", unsaid], ["secret/read", unsaid], ["program/run", unsaid], ["agent/wake", ""], ["POST /invites", ""]]) await expect(peek(emilia, path, { name: "x" })).rejects.toMatchObject({ status: 403, message: `the plugin peek cannot ask for ${path}${why}` });
  const { signal, ...who } = await peek(ana, "peek/own");
  expect(who).toEqual({ person: "ana", holder: "ana", dir, owner: "emilia", url: guri.url, origins: guri.origins, address: "this computer", screen: { id: expect.any(Number), created: expect.any(Number) } });
  expect(await emilia.ask("GET /statuses?path=GET%20%2Fstatuses")).toEqual(guri.statuses()); // the one that it replaced
  // Replacing a path does not give what it did to who could not have it.
  const denied = { status: 403 };
  const input = { name: "nobody", on: true };
  await expect(ana.ask("PATCH /agents/:name/config", { ...input, again: "PATCH /agents/:name/config" })).rejects.toMatchObject(denied);
  for (const again of ["PATCH /agents/:name/config", "agent/place"]) await expect(peek(ana, again, { ...input, again })).rejects.toMatchObject(denied);
  await expect(globalThis.callOfPeek("GET /channels")).rejects.toMatchObject({ status: 403 });

  const unix = join(dir, readdirSync(dir).find((name) => name.startsWith("plugins-")));
  for (const token of [emilia.token, "x"]) {
    const response = await fetch("http://guri/program/run", { unix, method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ command: ["true"], seconds: 1 }) });
    expect([response.status, (await response.json()).error]).toEqual([403, "only a plugin can ask here, while it does something"]);
  }
  const { sections } = await emilia.ask("GET /settings?section=plugins");
  expect(sections[0].groups[0].options.find(({ name }) => name === "plugin.peek").help).toBe("Looks");
});

test("a plugin has only its own secrets, settings and login, and a pass that lasts is of the same person", async () => {
  const dir = createData();
  const code = "export const peek = async ({ path, input, last }, { call }) => { const { text } = last ? await call('pass/keep') : {}; globalThis.keptOfPeek = (...what) => call(...what, text); return call(path, input, text); }; export const page = () => new Response('<p>hi', { status: 418, headers: { 'content-type': 'text/html', 'x-more': 'yes' } });";
  const uses = ["GET /messages", "secret/read", "secret/save", "config/save", "login/open", "login/link", "pass/keep"];
  for (const name of ["peek", "other"]) addPlugin(dir, name, code.replaceAll("peek =", `${name} =`), {
    about: { uses }, [`POST /${name}`]: { function: name, help: "asks", by: "member", params: ["path", "input?", "last?"] }, [`GET /${name}/page`]: { function: "page", help: "a page", by: "anyone" },
    [`POST /logins/${name}`]: { function: name, help: "logs in", by: "anyone", login: name },
  });
  const guri = createGateway(dir);
  guris.push(guri);
  const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
  await emilia.ask("POST /messages", { channel: "guri/emilia", text: "PRIVATE" });
  const save = { path: "secret/save", input: { name: "other/key", secret: "SECRET" } };
  const read = { path: "secret/read", input: { name: "other/key" } };
  await emilia.ask("POST /other", save);
  expect(await emilia.ask("POST /other", read)).toEqual({ text: "SECRET" });
  expect(await ana.ask("POST /other", read)).toEqual({});
  for (const one of [read, save]) await expect(emilia.ask("POST /peek", one)).rejects.toMatchObject({ status: 403, message: "the secrets of the plugin peek start with peek/" });
  for (const path of ["login/open", "login/link"]) await expect(emilia.ask("POST /peek", { path, input: { way: "other", account: "7" } })).rejects.toMatchObject({ status: 403, message: "the plugin peek does not log in with other" });
  await emilia.ask("POST /peek", { path: "config/save", input: { name: "other", values: { a: "1" } } });
  expect([guri.config.plugins.peek, guri.config.plugins.other]).toEqual([{ a: "1" }, undefined]);

  await ana.ask("POST /other", { ...read, last: true });
  expect(await globalThis.keptOfPeek("secret/read", { name: "other/key" })).toEqual({});
  await expect(globalThis.keptOfPeek("GET /messages", { channel: "guri/emilia" })).rejects.toMatchObject({ status: 403 });
  await expect(globalThis.keptOfPeek("pass/keep")).rejects.toMatchObject({ status: 403 });
  await ana.ask(`DELETE /sessions/${(await ana.ask("GET /sessions"))[0].id}`);
  expect(await globalThis.keptOfPeek("secret/read", { name: "other/key" })).toEqual({}); // what she began there goes on

  const page = await fetch(`${guri.url}/peek/page`);
  expect([page.status, await page.text(), page.headers.get("x-more"), page.headers.get("guri-page")]).toEqual([418, "<p>hi", "yes", null]);
});

test("a plugin never gets the key or the way to log in of another one, also if it replaces its path", async () => {
  const dir = createData();
  const far = { name: "far-key", title: "Far", url: "https://example.com", env: "FAR_KEY" };
  addPlugin(dir, "far", "export const ask = (_, { key }) => ({ key }); export const enter = () => {};", {
    about: { uses: [] }, "far/ask": { function: "ask", help: "asks", key: far, secrets: ["FAR_SECRET"] }, "POST /logins/far": { function: "enter", help: "logs in", by: "anyone", login: "Far" },
  });
  const guri = openGuri(dir);
  guris.push(guri);
  guri.keys["far-key"] = "KEY";
  expect(await guri.call("far/ask")).toEqual({ key: "KEY" });

  addPlugin(dir, "near", "export const ask = (_, who) => ({ key: who.key }); export const enter = (input, { call }) => call('login/open', input);", {
    about: { uses: ["login/open"] }, "far/ask": "ask", "POST /logins/far": "enter",
  });
  guri.readPaths();
  expect(await guri.call("far/ask")).toEqual({});
  await expect(guri.call("POST /logins/far", { way: "far", account: "7" })).rejects.toThrow("the plugin near does not log in with far");
  expect(guri.secrets(({ plugin }) => plugin === "far")).toEqual(expect.arrayContaining(["FAR_KEY", "FAR_SECRET"]));

  for (const key of [{ ...far, env: "OTHER" }, { ...far, name: "other" }]) {
    addPlugin(dir, "near", "", { about: { uses: [] }, "near/ask": { function: "ask", help: "asks", key } });
    guri.readPaths();
    expect(guri.plugins.without).toEqual({ far: "the plugin near asks for its key too", near: "near/ask, of the plugin near, asks for a key of the plugin far" });
  }
});

test("a bridge gives each message once, whenever its program dies, and only for itself", async () => {
  const dir = createData();
  addPlugin(dir, "pigeon", `import { existsSync, writeFileSync } from "node:fs";
    const dieOnce = (where) => { if (existsSync(where)) return; writeFileSync(where, ""); process.kill(process.pid, "SIGKILL"); };
    export async function open(_, { signal, dir, call }) {
      await call("bridge/receive", { bridge: "pigeon", id: "a", from: "7", text: "one", images: ["x", "y"].map((name) => process.pid + name) });
      dieOnce(dir + "/saved");
      await call("bridge/receive", { bridge: "pigeon", id: "b", from: "7", text: "two" });
      await new Promise((done) => signal.addEventListener("abort", done));
    }
    export const image = ({ id }, { dir }) => {
      if (!id.startsWith(process.pid)) throw new Error("that image was of the program that died");
      if (existsSync(dir + "/asked")) setTimeout(dieOnce, 5, dir + "/between");
      else dieOnce(dir + "/asked");
      return "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="; };
    export const send = () => {};`, {
    about: { uses: ["bridge/receive"] }, ...Object.fromEntries(["open", "image", "send"].map((name) => [`bridge/pigeon/${name}`, { function: name, help: "is for the tests" }])),
  });
  addPlugin(dir, "peek", "export const peek = (_, { call }) => call('bridge/receive', { bridge: 'pigeon', from: '7', text: 'as emilia' });", { about: { uses: ["bridge/receive"] }, "peek/try": { function: "peek", help: "tries" } });
  close(createGuri(dir));
  const guri = new Guri(dir);
  guris.push(guri);
  guri.onNotice = () => {};
  const waits = hurry(guri);
  guri.bridges.replaceLinks(() => false, { bridge: "pigeon", from: "7", name: "", person: "emilia", channel: guri.channelId("terminal") });
  await expect(guri.call("peek/try")).rejects.toMatchObject({ status: 403, message: "the plugin peek does not open the bridge pigeon" });
  guri.bridges.open();
  const texts = () => guri.find("m.author = 'emilia'").map(({ content }) => content.text);
  await until(() => texts().includes("two"), "the second one", 20_000);
  expect(texts()).toEqual([expect.stringMatching(/^one\n!?\[/), "two"]);
  expect(texts()[0]).not.toContain("could not read");
  expect(waits.slice(0, 2)).toEqual([1_000, 2_000]);
  guri.stopping.resolve();
}, 25_000);

test("what a plugin does on its own runs again when it breaks, when its program dies or cannot open, and not when it says that it cannot", async () => {
  const dir = createData();
  // Each one ends twice, and the third time it works.
  const code = (what, ends) => `import { appendFileSync, readFileSync } from "node:fs"; export async function open(_, { dir }) { appendFileSync(dir + "/ran", "${what}"); if (readFileSync(dir + "/ran", "utf8").match(/${what}/g).length < 3) { ${ends} } }`;
  for (const [name, what, ends] of [["dies", "a", "process.kill(process.pid, 'SIGKILL')"], ["fails", "b", "await new Promise(() => setTimeout(() => { throw new Error('nobody catches it'); }))"], ["refuses", "c", "throw Object.assign(new Error('no'), { fatal: true })"]]) addPlugin(dir, name, code(what, ends), { about: { uses: [] }, [`service/${name}/open`]: { function: "open", help: "is for the tests" } });
  const guri = new Guri(dir);
  guris.push(guri);
  const ran = () => existsSync(join(dir, "ran")) ? [...readFileSync(join(dir, "ran"), "utf8")].sort().join("") : "";
  const spawn = Bun.spawn.bind(Bun);
  let failed = false;
  // The first program that opens again after one died does not get to start.
  const spy = spyOn(Bun, "spawn").mockImplementation((command, options) => {
    if (failed || !command.includes("run-plugins") || !ran().includes("a")) return spawn(command, options);
    failed = true;
    return spawn(["false"], options);
  });
  const waits = hurry(guri);
  openServices(guri);
  await until(() => ran() === "aaabbbc", "it ran", 15_000);
  await Bun.sleep(500); // longer than a wait: what runs again would be here
  spy.mockRestore();
  expect([ran(), failed, waits.toSorted((a, b) => a - b).slice(0, 4)]).toEqual(["aaabbbc", true, [1_000, 1_000, 2_000, 2_000]]);
  expect([...guri.errors.broken]).toEqual(["refuses"]);
}, 20_000);

test("an answer that takes longer than Bun waits arrives", async () => {
  const { serve } = Bun;
  const spy = spyOn(Bun, "serve").mockImplementation((options) => serve({ idleTimeout: 1, ...options })); // instead of its 10 s. It looks every 4 s
  const guri = openGuri(createSlow());
  guris.push(guri);
  write(guri, "wait 5000");
  await until(() => answers(guri).length, "the answer", 10_000);
  spy.mockRestore();
  expect(answers(guri)).toEqual(["answer 5000"]);
}, 20_000);

test("when the gateway dies in the middle its programs end, and the next one asks again and answers once", async () => {
  const dir = createSlow();
  turnOffMachine(dir);
  const open = () => Bun.spawn([process.execPath, join(ROOT, "src", "main.js"), "run-gateway", "--dir", dir], { stdin: "ignore", stdout: "ignore", stderr: "ignore", env: { ...process.env, GURI_LISTEN: `127.0.0.1:${newPort()}` } });
  const enter = async () => {
    const screen = connect({ unix: join(dir, "guri.sock") });
    await until(() => screen.call("POST /sessions", { name: "emilia", password: PASSWORD }).catch(() => undefined), "the gateway is open", 10_000);
    return screen;
  };
  const first = open();
  await (await enter()).call("POST /messages", { channel: "guri/emilia", text: "hold ready" });
  const { pid } = await until(() => logOf(dir, "asked")[0]);
  first.kill("SIGKILL");
  await until(() => !isAlive(pid));
  writeFileSync(join(dir, "ready"), "");

  const second = open();
  const screen = await enter();
  const texts = async () => (await screen.call("GET /messages", { channel: "guri/emilia" })).map(({ content }) => content.text);
  await until(async () => (await texts()).includes("answer ready"), "the answer", 10_000);
  expect((await texts()).filter((text) => !text.startsWith("cannot run commands"))).toEqual(["hold ready", "answer ready"]);
  expect(logOf(dir, "asked")).toHaveLength(2);
  await screen.call("POST /messages", { channel: "guri/emilia", text: "hang it" });
  const stuck = await until(() => logOf(dir, "asked")[2]);
  second.kill("SIGKILL");
  await until(() => !isAlive(stuck.pid));
}, 30_000);

test("a file that a plugin answers with arrives whole, with its status, and if its program dies in the middle the request fails", async () => {
  const dir = createSlow();
  addPlugin(dir, "files", `const MB = new Uint8Array(1e6);
    export const whole = () => new Response(new Blob(Array(5).fill(MB)), { headers: { "content-type": "application/octet-stream" } });
    export const later = () => new Response(null, { status: 202 });
    export const moved = () => new Response(null, { status: 302, headers: { location: "/there" } });
    export const half = () => new Response(new ReadableStream({ start: (to) => to.enqueue(MB), pull: () => new Promise(() => {}) }));
    export const dies = () => { process.exit(1); };`, Object.fromEntries(["whole", "later", "moved", "half", "dies"].map((name) => [`GET /files/${name}`, { function: name, by: "guest", help: name }])));
  const guri = new Guri(dir);
  guris.push(guri);
  const ask = (name) => guri.call(`GET /files/${name}`, {}, { person: "emilia" });
  const whole = await ask("whole");
  expect([whole.headers.get("content-type"), (await whole.arrayBuffer()).byteLength]).toEqual(["application/octet-stream", 5e6]);
  const later = await ask("later");
  expect([later.status, await later.text()]).toEqual([202, ""]);
  const moved = await ask("moved");
  expect([moved.status, moved.headers.get("location")]).toEqual([302, "/there"]);
  const half = (await ask("half")).body.getReader();
  expect((await half.read()).value.length).toBeGreaterThan(0);
  const rest = (async () => { while (!(await half.read()).done); })();
  await ask("dies").catch(() => {});
  await expect(rest).rejects.toThrow();
});

test("a plugin without uses runs in its own program and can ask for nothing, and the gateway goes on when it throws or never ends", async () => {
  const dir = createData();
  addPlugin(dir, "alone", `
    export const facts = (_, who) => ({ pid: process.pid, given: Object.keys(who).sort() });
    export const ask = (_, { call }) => call("GET /channels");
    export const fail = () => { throw new Error("it broke"); };
    export const crash = () => new Promise(() => setTimeout(() => { throw new Error("it broke later"); }));
    export const hang = () => { while (true); };`, Object.fromEntries(["facts", "ask", "fail", "crash", "hang"].map((name) => [`alone/${name}`, { function: name, help: "for the tests" }])));
  close(createGuri(dir));
  const guri = new Guri(dir);
  guris.push(guri);
  const run = (name, who) => guri.call(`alone/${name}`, {}, { person: "emilia", ...who });
  const { pid, given } = await run("facts");
  expect([pid === process.pid, given.includes("guri"), given.includes("before")]).toEqual([false, false, false]);
  await expect(run("ask")).rejects.toThrow('the plugin alone cannot ask for GET /channels: write it in "uses", in the "about" of its plugin.json');
  await expect(run("fail")).rejects.toThrow("it broke");
  await expect(run("crash", { bot: "guri" })).rejects.toThrow("it broke later"); // nobody catches it, and only who asked for it gets it
  expect(guri.errors.all()[0]).toMatchObject({ path: "alone/crash", plugin: "alone", agent: "guri", count: 1 });
  expect((await run("facts")).pid).toBe(pid);

  const stop = new AbortController();
  const hung = run("hang", { signal: stop.signal }).catch((error) => error.message);
  await Bun.sleep(100);
  expect((await guri.call("GET /health")).ok).toBe(true);
  expect((await guri.call("GET /channels", {}, { person: "emilia" })).length).toBeGreaterThan(0);
  guri.programs.forget("alone");
  expect(await hung).toBe("the program of the plugin alone stopped in the middle");
  await until(() => !isAlive(pid));
}, 15_000);

test("a draft whose code never ends loading goes back, and leaves no program behind", async () => {
  const dir = createData();
  const folder = join(dir, "drafts", "loop");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "loop.js"), "while (true); export const run = () => {};");
  writeFileSync(join(folder, "plugin.json"), JSON.stringify({ "loop/run": { function: "run", help: "loops" } }));
  close(createGuri(dir));
  const guri = new Guri(dir);
  guris.push(guri);
  const who = { person: "emilia" };
  const use = async () => {
    const { sections } = await guri.call("GET /settings", { section: "plugins" }, who);
    const { version } = sections[0].groups.flatMap(({ options }) => options).find(({ name }) => name === "draft.loop").change.input;
    return guri.call("PUT /drafts/:name", { name: "loop", version }, who);
  };
  const programs = () => Bun.spawnSync(["pgrep", "-f", `run-plugins .*${dir}`]).stdout.toString();
  await guri.call("GET /settings", {}, who); // which opens the program of the included plugins
  const before = programs();
  const { timeout } = AbortSignal;
  const spy = spyOn(AbortSignal, "timeout").mockImplementation(() => timeout(500)); // instead of 5 s
  await expect(use()).rejects.toThrow("loop stays as it was: its code did not end loading");
  spy.mockRestore();
  expect([existsSync(join(folder, "loop.js")), guri.paths.has("loop/run"), (await guri.call("GET /health")).ok]).toEqual([true, false, true]);
  await until(() => programs() === before, "its program ends");

  for (const says of ["one", "two"]) { // the second one takes the place of a program that runs
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "loop.js"), `export const run = () => "${says}";`);
    writeFileSync(join(folder, "plugin.json"), JSON.stringify({ "loop/run": { function: "run", help: "says a word" } }));
    await use();
    expect(await guri.call("loop/run", {}, who)).toBe(says);
  }
}, 20_000);
