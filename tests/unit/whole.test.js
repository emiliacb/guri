/** A turn of an agent that is a program and does all of it in its machine, with a Claude Code that is not the real one. */
import { afterEach, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { openBoat, turnOn } from "../boat.js";
import { PASSWORD, close, createData, say, settle, until } from "../setup.js";

const TOKEN = `sk-ant-oat01-${"t".repeat(40)}`;
let boat;
afterEach(() => boat.close());

/** Opens guri with @claude, whose program does the `steps` of a script, with what is here to write them. */
async function openWith(script) {
  boat = openBoat();
  boat.program("claude-code.js", `
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
const url = args.includes("--mcp-config") && JSON.parse(args[args.indexOf("--mcp-config") + 1]).mcpServers.guri.url; // step by step it has none
const asked = readFileSync(0, "utf8");
writeFileSync("${boat.root}/input", asked);
let last = asked.length;
const write = (type, content, more) => console.log(JSON.stringify({ type, message: { content }, parent_tool_use_id: null, ...more }));
const text = (value) => write("assistant", [{ type: "text", text: value }]);
const use = (name, input) => { write("assistant", [{ type: "tool_use", id: "toolu_" + ++last, name, input }]); return "toolu_" + last; };
const got = (id, content) => write("user", [{ type: "tool_result", tool_use_id: id, content }]);
const bash = (command) => got(use("Bash", { command }), spawnSync("/bin/bash", ["-c", command]).stdout.toString().trim());
const post = async (method, params) => (await (await fetch(url, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()).result;
const ask = async (id, name, input) => (await post("tools/call", { name, arguments: input, _meta: { "claudecode/toolUseId": id } })).content;
async function guri(name, input) {
  const id = use("mcp__guri__" + name, input);
  const content = await ask(id, name, input);
  got(id, content);
  return content[0].text;
}
/** Starts a command in a group of its own, as the real one does, and ends it when it is told to end. */
function start(command) {
  const id = use("Bash", { command });
  const { pid } = spawn("/bin/bash", ["-c", command], { detached: true, stdio: "ignore" });
  process.on("SIGTERM", () => setTimeout(() => { process.kill(-pid, "SIGKILL"); process.exit(143); }, 300));
  return id;
}
const end = (result, more) => console.log(JSON.stringify({ result, ...more, type: "result" }));
${script}`);
  boat.program("claude", `#!/bin/bash\nexec node "${boat.root}/bin/claude-code.js" "$@"`);
  return openAgain(createData());
}

async function openAgain(dir) {
  rmSync(join(dir, "plugins", "claude"), { recursive: true, force: true }); // so it is the included one
  const guri = turnOn(boat, {}, dir);
  await guri.unlock("emilia", PASSWORD);
  await guri.connect("emilia", "claude-code", TOKEN);
  return guri;
}

const [FULL, LONG] = [`81.${process.pid}`, `82.${process.pid}`];
const running = (what) => Bun.spawnSync(["pgrep", "-f", what]).stdout.toString();
const contents = (guri) => guri.find("m.author = 'claude'").map(({ content }) => content);

test("an agent does its turn in its machine with its own tools and the ones of guri, and each step is seen", async () => {
  const guri = await openWith(`
text("I look");
bash("echo $CLAUDE_CODE_OAUTH_TOKEN > saved; cat saved; pwd");
const { tools } = await post("tools/list", {});
const config = await guri("config", {});
end([config.includes("bash_seconds"), tools.some(({ name }) => name === "read"), tools.some(({ name }) => name === "bash")].join());`);
  const logs = [];
  const { error, log } = console;
  console.error = console.log = (...parts) => logs.push(parts.join(" "));
  try { expect(await say(guri, "what do you have?", "claude/emilia")).toBe("true,true,false"); } finally { Object.assign(console, { error, log }); }

  const [first, ran, second, config] = contents(guri);
  expect(first).toMatchObject({ blocks: [{ type: "text", text: "I look" }, { type: "tool_use", name: "Bash" }], inside: true });
  expect(ran.result).toMatch(/^\[a secret\]\n.*\/workspace$/);
  expect(second.blocks).toMatchObject([{ type: "tool_use", name: "config" }]);
  expect(config.result).toContain("bash_seconds");
  expect(boat.boxes.map(({ labels }) => labels.agent)).toEqual(["claude"]);
  for (const { command } of boat.commands) expect(command).not.toContain(TOKEN);
  expect(JSON.stringify([logs, guri.find("TRUE"), boat.boxes])).not.toContain(TOKEN);
  expect(readFileSync(join(boat.root, "input"), "utf8")).toContain("what do you have?");
  close(guri);
}, 20_000);

test("its own tools count in the steps that one answer can have", async () => {
  const guri = await openWith(`
if (args.includes("--json-schema")) end("", { structured_output: { text: "two are done", calls: [] } });
else {
  got(start("sleep ${FULL}"), "it goes on");
  for (let i = 0; i < 50; i++) { bash("echo x >> times"); await new Promise((done) => setTimeout(done, 200)); }
}`);
  guri.config.channels["claude/emilia"] = { max_steps: 2 };
  guri.saveConfig(guri.config);
  expect(await say(guri, "go", "claude/emilia")).toContain("two are done");
  expect(contents(guri).filter(({ blocks }) => blocks)).toHaveLength(2);
  expect(contents(guri).at(-1).cut).toBe(true);
  expect(running(`sleep ${FULL}`)).toBe("");
  close(guri);
}, 20_000);

test("stopping it ends its program, and one that goes on while the gateway is closed is not lost", async () => {
  const guri = await openWith(`
bash("echo x >> times");
if (asked.includes("forever")) { start("sleep ${LONG}"); await new Promise((done) => setTimeout(done, 60_000)); }
use("Bash", { command: "slow" });
await new Promise((done) => setTimeout(done, 1_500));
got("toolu_" + last, "slept");
bash("cat times");
end("done");`);
  const said = say(guri, "forever", "claude/emilia");
  await until(() => running(`sleep ${LONG}`));
  await guri.call("DELETE /channels/:channel/turn", { channel: "claude/emilia" }, { person: "emilia" });
  expect(await said).toBe("emilia stopped claude.");
  await until(() => !running(`${boat.root}/bin/claude-code.js`));
  expect(running(`sleep ${LONG}`)).toBe("");
  rmSync(join(boat.boxes[0].home, "workspace", "times"));

  guri.send("/clear", { channel: guri.channelId("claude/emilia"), author: "emilia" });
  await settle(guri);
  const before = contents(guri).length;
  guri.send("slowly", { channel: guri.channelId("claude/emilia"), author: "emilia" });
  await until(() => contents(guri).length >= before + 4);
  await guri.stop();
  close(guri);
  await guri.plugins.forget();
  const other = await openAgain(guri.dir);
  other.pump();
  await settle(other);
  const after = contents(other).slice(before);
  expect(after.filter(({ call }) => call).map(({ result }) => result)).toEqual(["", "slept", "x"]);
  expect(after.at(-1).text).toBe("done");
  close(other);
}, 30_000);

/** Counts how many times a tool of guri runs, and makes it slow. */
function count(guri, ms = 0) {
  const path = [...guri.paths.values()].find(({ as }) => as === "config");
  const { run } = path;
  const counted = { times: 0 };
  path.run = async (...all) => {
    counted.times++;
    await Bun.sleep(ms);
    return run(...all);
  };
  return counted;
}

test("a tool of guri runs once although it is asked again, or before its step is known", async () => {
  const guri = await openWith(`
const early = ask("toolu_" + (last + 1), "config", {});
await new Promise((done) => setTimeout(done, 300));
const id = use("mcp__guri__config", {});
const first = await early;
const again = await ask(id, "config", {});
got(id, again);
end(String(JSON.stringify(first) === JSON.stringify(again)));`);
  const counted = count(guri);
  expect(await say(guri, "look", "claude/emilia")).toBe("true");
  expect(counted.times).toBe(1);
  expect(contents(guri).filter(({ call }) => call)).toHaveLength(1);
  close(guri);
}, 20_000);

test("a tool of guri that had begun when the turn was lost is not done again", async () => {
  const guri = await openWith(`
end(await guri("config", {}));`);
  const counted = count(guri, 2_000);
  guri.send("look", { channel: guri.channelId("claude/emilia"), author: "emilia" });
  await until(() => counted.times);
  const { blocks } = contents(guri)[0];
  close(guri); // as if it died: what the tool returned is not saved
  await guri.plugins.forget();
  const other = await openAgain(guri.dir);
  expect(contents(other).at(-1)).toEqual({ call: blocks[0].id });
  const again = count(other);
  other.pump();
  await settle(other);
  expect(again.times).toBe(0);
  expect(contents(other).at(-1).text).toContain("it was interrupted halfway");
  close(other);
}, 40_000);

test("a secret is not saved, whatever its characters are, and a command of its own has the time of the settings", async () => {
  const guri = await openWith(`
bash('printf %s "$WORD"');
end(process.env.WORD + " " + process.env.BASH_MAX_TIMEOUT_MS + " " + process.env.BASH_DEFAULT_TIMEOUT_MS);`);
  const word = 'a"b\\c\nd';
  guri.paths.get("bash/env").run = async () => ({ env: { WORD: word }, secrets: [word] });
  guri.config.channels["claude/emilia"] = { bash_seconds: 7 };
  guri.saveConfig(guri.config);
  expect(await say(guri, "show it", "claude/emilia")).toBe("[a secret] 7000 7000");
  expect(contents(guri).find(({ call }) => call).result).toBe("[a secret]");
  close(guri);
}, 20_000);

test("a tool of guri does not get a secret, also if the gateway has another one since then", async () => {
  const guri = await openWith(`
await guri("config", { channel: process.env.WORD });
end(await guri("config", { channel: process.env.WORD }));`);
  const word = 'old"secret';
  const env = guri.paths.get("bash/env");
  env.run = async () => ({ env: { WORD: word }, secrets: [word] });
  const path = [...guri.paths.values()].find(({ as }) => as === "config");
  const got = [];
  path.run = async ({ channel }) => {
    got.push(channel);
    env.run = async () => ({ env: { WORD: "new" }, secrets: ["new"] });
    return "seen";
  };
  expect(await say(guri, "show it", "claude/emilia")).toBe("seen");
  expect(got).toEqual(["[a secret]", "[a secret]"]);
  expect(JSON.stringify(contents(guri))).not.toContain("old");
  close(guri);
}, 20_000);

test("what a tool of guri did while the gateway closes is saved", async () => {
  const guri = await openWith(`
end(await guri("config", {}));`);
  const counted = count(guri, 700);
  guri.send("look", { channel: guri.channelId("claude/emilia"), author: "emilia" });
  await until(() => counted.times);
  await guri.stop();
  close(guri);
  await guri.plugins.forget();
  const other = await openAgain(guri.dir);
  expect(contents(other).find(({ call }) => call).result).toContain("bash_seconds");
  const again = count(other);
  other.pump();
  await settle(other);
  expect(again.times).toBe(0);
  expect(contents(other).at(-1).text).toContain("bash_seconds");
  close(other);
}, 20_000);
