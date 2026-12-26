/** The programs of the plugins as they are, each in its own process. The provider is a plugin that does what the last message says. */
import { afterAll, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { connect } from "../../src/client.js";
import { Fatal, Guri } from "../../src/guri.js";
import { PASSWORD, ROOT, addPlugin, close, createGuri, newPort, openGuri, until } from "../setup.js";

const SLOW = `import { appendFileSync } from "node:fs";
import { Fatal } from "guri";
export async function answer(input, { signal, ...who }) {
  const [, word, ms] = JSON.stringify(input.messages.at(-1)).match(/(wait|break|hang) (\\w+)/);
  const write = (what) => appendFileSync(who.dir + "/log", JSON.stringify({ what, ms, pid: process.pid, input, who, env: process.env.OTHER_KEY }) + "\\n");
  write("asked");
  signal.addEventListener("abort", () => write("stopped"));
  if (word === "break") throw new Fatal("it is broken");
  while (word === "hang");
  if (word === "wait") await Bun.sleep(Number(ms));
  return { content: [{ type: "text", text: "answer " + ms }], stop: "end_turn" };
}`;
const guris = [];
afterAll(() => guris.forEach(close));

function createSlow() {
  const dir = newFolder();
  addPlugin(dir, "claude", SLOW, { "provider/slow/ask": { function: "answer", help: "answers", models: ["slow"] } });
  addPlugin(dir, "other", "", { "provider/other/ask": { function: "answer", help: "answers", models: ["other"], secrets: ["OTHER_KEY"] } });
  close(createGuri(dir));
  return dir;
}
function openSlow() {
  const guri = new Guri(createSlow());
  guris.push(guri);
  return guri;
}
const logOf = (dir, wanted) => existsSync(join(dir, "log")) ? readFileSync(join(dir, "log"), "utf8").trim().split("\n").map((line) => JSON.parse(line)).filter(({ what }) => what === wanted) : [];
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
  expect(who).toEqual({ person: "emilia", bot: "guri", channel: guri.channelId("guri/emilia"), dir: guri.dir, owner: "emilia" });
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

test("a stop reaches the provider, and when its program dies in the middle the bot asks again and answers once", async () => {
  const guri = openSlow();
  write(guri, "wait 60000");
  await until(() => logOf(guri.dir, "asked").length);
  guri.call("DELETE /channels/:channel/turn", { channel: "guri/emilia" }, { person: "emilia" });
  await until(() => logOf(guri.dir, "stopped").length);

  const notices = [];
  guri.onNotice = (_, text) => notices.push(text);
  write(guri, "wait 1000");
  const { pid } = await until(() => logOf(guri.dir, "asked")[1]);
  process.kill(pid, "SIGKILL");
  await until(() => answers(guri).includes("answer 1000"), "the answer", 10_000);
  expect(answers(guri)).toEqual(["emilia stopped guri.", "answer 1000"]);
  expect(notices).toEqual(["guri failed in guri/emilia, retrying: the program of the plugin claude stopped before it answered"]);
  expect(logOf(guri.dir, "asked").map((one) => one.pid === pid)).toEqual([true, true, false]);
}, 15_000);

test("an answer that takes longer than Bun waits arrives", async () => {
  const guri = openSlow();
  write(guri, "wait 13000");
  await until(() => answers(guri).length, "the answer", 16_000);
  expect(answers(guri)).toEqual(["answer 13000"]);
}, 20_000);

test("when the gateway dies in the middle its programs end, and the next one asks again and answers once", async () => {
  const dir = createSlow();
  const open = () => Bun.spawn([process.execPath, join(ROOT, "src", "main.js"), "run-gateway", "--dir", dir], { stdin: "ignore", stdout: "ignore", stderr: "ignore", env: { ...process.env, GURI_LISTEN: `127.0.0.1:${newPort()}` } });
  const enter = async () => {
    const screen = connect({ unix: join(dir, "guri.sock") });
    await until(() => screen.call("POST /sessions", { name: "emilia", password: PASSWORD }).catch(() => undefined), "the gateway is open", 10_000);
    return screen;
  };
  const first = open();
  await (await enter()).call("POST /messages", { channel: "guri/emilia", text: "wait 1500" });
  const { pid } = await until(() => logOf(dir, "asked")[0]);
  first.kill("SIGKILL");
  await until(() => !isAlive(pid));

  const second = open();
  const screen = await enter();
  const texts = async () => (await screen.call("GET /messages", { channel: "guri/emilia" })).map(({ content }) => content.text);
  await until(async () => (await texts()).length > 1, "the answer", 10_000);
  expect(await texts()).toEqual(["wait 1500", "answer 1500"]);
  expect(logOf(dir, "asked")).toHaveLength(2);
  await screen.call("POST /messages", { channel: "guri/emilia", text: "hang it" });
  const stuck = await until(() => logOf(dir, "asked")[2]);
  second.kill("SIGKILL");
  await until(() => !isAlive(stuck.pid));
}, 30_000);
