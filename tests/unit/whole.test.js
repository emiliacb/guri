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
import { spawnSync } from "node:child_process";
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
async function guri(name, input) {
  const id = use("mcp__guri__" + name, input);
  const { content } = await post("tools/call", { name, arguments: input });
  got(id, content);
  return content[0].text;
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
else for (let i = 0; i < 50; i++) { bash("echo x >> times"); await new Promise((done) => setTimeout(done, 200)); }`);
  guri.config.channels["claude/emilia"] = { max_steps: 2 };
  guri.saveConfig(guri.config);
  expect(await say(guri, "go", "claude/emilia")).toContain("two are done");
  expect(contents(guri).filter(({ blocks }) => blocks)).toHaveLength(2);
  expect(contents(guri).at(-1).cut).toBe(true);
  close(guri);
}, 20_000);

test("stopping it ends its program, and one that goes on while the gateway is closed is not lost", async () => {
  const guri = await openWith(`
bash("echo x >> times");
if (asked.includes("forever")) { use("Bash", { command: "sleep" }); await new Promise((done) => setTimeout(done, 60_000)); }
use("Bash", { command: "slow" });
await new Promise((done) => setTimeout(done, 1_500));
got("toolu_" + last, "slept");
bash("cat times");
end("done");`);
  const running = () => Bun.spawnSync(["pgrep", "-f", `${boat.root}/bin/claude-code.js`]).stdout.toString();
  const said = say(guri, "forever", "claude/emilia");
  await until(() => contents(guri).filter(({ call }) => call).length === 2);
  await guri.call("DELETE /channels/:channel/turn", { channel: "claude/emilia" }, { person: "emilia" });
  expect(await said).toBe("emilia stopped claude.");
  await until(() => !running());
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
