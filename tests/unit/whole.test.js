/** A turn of an agent that is a program and does all of it in its machine, with a Claude Code that is not the real one. */
import { afterEach, expect, test } from "bun:test";
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RELEASE } from "../../src/nono.js";
import { heardPath } from "../../src/outside.js";
import { openBoat, turnOn } from "../boat.js";
import { newFolder } from "../folders.js";
import { openNono } from "../nono.js";
import { PASSWORD, ROOT, close, createData, say, settle, until } from "../setup.js";

const TOKEN = `sk-ant-oat01-${"t".repeat(40)}`;
const { run: HEARD } = heardPath; // every guri has the same one, so what a test puts in it is taken away
let boat;
afterEach(() => {
  heardPath.run = HEARD;
  boat.close();
});

/** Opens guri with @claude, whose program does the `steps` of a script, with what is here to write them. */
async function openWith(script) {
  boat = openBoat();
  boat.program("claude-code.js", `
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
const asked = readFileSync(0, "utf8");
writeFileSync("${boat.root}/input", asked);
let last = asked.length;
const write = (type, content, more) => console.log(JSON.stringify({ type, message: { content }, parent_tool_use_id: null, ...more }));
const text = (value) => write("assistant", [{ type: "text", text: value }]);
const use = (name, input) => { write("assistant", [{ type: "tool_use", id: "toolu_" + ++last, name, input }]); return "toolu_" + last; };
const got = (id, content) => write("user", [{ type: "tool_result", tool_use_id: id, content }]);
const bash = (command) => got(use("Bash", { command }), spawnSync("/bin/bash", ["-c", command]).stdout.toString().trim());
/** A request to the API of guri, like the ones that its Bash can make. */
const curl = (path, body) => 'curl -s -H "Authorization: Bearer $GURI_TOKEN" ' + (body ? "-X PUT -d '" + JSON.stringify(body) + "' " : "") + '"$GURI_URL' + path + '"';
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

test("an agent does its turn in its machine with its own tools and the API of guri, and each step is seen", async () => {
  const guri = await openWith(`
text("I look");
bash("echo $CLAUDE_CODE_OAUTH_TOKEN > saved; cat saved; pwd");
bash(curl("/config"));
end(String(args.includes("--mcp-config")));`);
  const logs = [];
  const { error, log } = console;
  console.error = console.log = (...parts) => logs.push(parts.join(" "));
  try { expect(await say(guri, "what do you have?", "claude/emilia")).toBe("false"); } finally { Object.assign(console, { error, log }); }

  const [first, ran, second, config] = contents(guri);
  expect(first).toMatchObject({ blocks: [{ type: "text", text: "I look" }, { type: "tool_use", name: "Bash" }], inside: true });
  expect(ran.result).toMatch(/^\[a secret\]\n.*\/workspace$/);
  expect(second.blocks).toMatchObject([{ type: "tool_use", name: "Bash" }]);
  expect(config.result).toContain("bash_seconds");
  expect(boat.boxes.map(({ labels }) => labels.agent)).toEqual(["claude"]);
  for (const { command } of boat.commands) expect(command).not.toContain(TOKEN);
  expect(JSON.stringify([logs, guri.find("TRUE"), boat.boxes])).not.toContain(TOKEN);
  expect(readFileSync(join(boat.root, "input"), "utf8")).toContain("what do you have?");
  close(guri);
}, 20_000);

test("where nono runs, a program that would get its key in its environment does not start", async () => {
  const nono = openNono();
  const included = { ...RELEASE };
  Object.assign(RELEASE, nono.release);
  try {
    const first = await openWith('end("it ran");');
    const { dir } = first;
    close(first);
    const folder = join(dir, "plugins", "claude");
    cpSync(join(ROOT, "plugins", "claude"), folder, { recursive: true });
    writeFileSync(join(folder, "claude.js"), readFileSync(join(folder, "claude.js"), "utf8").replace("credential: {", "nothing: {"));
    const guri = turnOn(boat, {}, dir);
    await guri.unlock("emilia", PASSWORD);
    await guri.connect("emilia", "claude-code", TOKEN);
    const said = await say(guri, "who am I", "claude/emilia");
    expect(said).toContain("claude would get its key where the agent can read it");
    expect(said).not.toContain(TOKEN);
    close(guri);
  } finally {
    Object.assign(RELEASE, included);
    nono.close();
  }
}, 30_000);

test("where the machine can, the program gets a substitute of the account, and only the proxy has the real one", async () => {
  const nono = openNono();
  const included = { ...RELEASE };
  Object.assign(RELEASE, nono.release);
  try {
    const guri = await openWith(`
end([process.env.CLAUDE_CODE_OAUTH_TOKEN.slice(0, 5), /^http:.*model$/.test(process.env.ANTHROPIC_BASE_URL), process.env.GURI_WRAPPED].join());`);
    expect(await say(guri, "who am I", "claude/emilia")).toBe("guri-,true,1");
    expect(JSON.parse(readFileSync(join(guri.dir, "boat.json"), "utf8")).machines).toMatchObject(Object.fromEntries(Object.keys(JSON.parse(readFileSync(join(guri.dir, "boat.json"), "utf8")).machines).map((key) => [key, { nono: true }])));
    expect(nono.ran()).toContain(`key=${TOKEN}`);
    await until(() => !nono.proxying());

    boat.program("claude-code.js", "setTimeout(() => {}, 60_000);");
    const before = nono.ran().split("pid=").length;
    const waiting = say(guri, "wait", "claude/emilia");
    await until(() => nono.ran().split("pid=").length > before && nono.proxying());
    await guri.call("DELETE /channels/:channel/turn", { channel: "claude/emilia" }, { person: "emilia" });
    await waiting;
    await until(() => !nono.proxying());

    close(guri);
  } finally {
    Object.assign(RELEASE, included);
    nono.close();
  }
}, 20_000);

/** Runs a test with the release of a nono that is not one, made with these options. */
async function withNono(options, body) {
  const nono = openNono(options);
  const included = { ...RELEASE };
  Object.assign(RELEASE, nono.release);
  try { await body(nono); } finally {
    Object.assign(RELEASE, included);
    nono.close();
  }
}

/** What the turns said of their machine. */
function noted(guri) {
  const notes = [];
  const { run } = guri.paths.get("program/note");
  guri.paths.get("program/note").run = (said, who) => (notes.push(said), run(said, who));
  return notes;
}

test("where nono does not start, the program runs without it, and it is said", () => withNono({ broken: true }, async () => {
  const guri = await openWith(`end(process.env.GURI_WRAPPED ? "protected" : "as before");`);
  const notes = noted(guri);
  expect(await say(guri, "hello", "claude/emilia")).toBe("as before");
  expect(notes).toEqual([{ text: expect.stringContaining("no Landlock here"), ran: false }]);
  close(guri);
}), 30_000);

test("what fails under nono, also before it uses a tool, does not run again without it or with the account", () => withNono({}, async (nono) => {
  const runs = join(newFolder(), "runs");
  const guri = await openWith(`
writeFileSync("${runs}", process.env.GURI_WRAPPED + " " + process.env.CLAUDE_CODE_OAUTH_TOKEN.slice(0, 5) + "\\n", { flag: "a" });
end("overloaded", { is_error: true });`);
  guri.onNotice = () => {};
  const waiting = say(guri, "hello", "claude/emilia");
  await until(() => existsSync(runs), "it ran", 20_000);
  await Bun.sleep(1_000);
  await guri.call("DELETE /channels/:channel/turn", { channel: "claude/emilia" }, { person: "emilia" });
  await waiting;
  expect([...new Set(readFileSync(runs, "utf8").trim().split("\n"))]).toEqual(["1 guri-"]);
  nono.breakProxy();
  rmSync(runs);
  const failed = [];
  guri.onNotice = (_, text) => failed.push(text);
  const again = say(guri, "again", "claude/emilia");
  await until(() => failed.some((text) => text.includes("the proxy of nono does not start")));
  await guri.call("DELETE /channels/:channel/turn", { channel: "claude/emilia" }, { person: "emilia" });
  await again;
  expect(existsSync(runs)).toBe(false);
  close(guri);
}), 30_000);

test("the gateway keeps that nono ran also when the line that says it first did not arrive", () => withNono({}, async () => {
  const guri = await openWith(`bash("true");\nend("done");`);
  const heard = guri.paths.get("agent/heard");
  const { run } = heard;
  const lines = [];
  heard.run = (input, who) => {
    lines.push(JSON.parse(input.line));
    return "note" in lines.at(-1) ? undefined : run(input, who);
  };
  const notes = noted(guri);
  expect(await say(guri, "go", "claude/emilia")).toBe("done");
  expect(lines.filter((line) => line.n).every((line) => line.ran)).toBe(true);
  expect(notes).toEqual([{ text: "", ran: true }]);
  expect(Object.values(JSON.parse(readFileSync(join(guri.dir, "boat.json"), "utf8")).machines)).toMatchObject([{ nono: true }]);
  close(guri);
}), 30_000);

test("a node too old to close its debugger ends the turn, and says why", async () => {
  const guri = await openWith(`end("ran");`);
  boat.program("node", `#!/bin/bash\n[ "$*" != "-e 0" ] || { echo "node: --disable-sigusr1 is not allowed in NODE_OPTIONS" >&2; exit 9; }\nexec "${process.execPath}" "$@"`);
  const failed = [];
  guri.onNotice = (_, text) => failed.push(text);
  const answer = await say(guri, "go", "claude/emilia");
  expect([answer, ...failed].join()).toContain("22.14 or later");
  expect(existsSync(join(boat.root, "input"))).toBe(false);
  close(guri);
}, 30_000);

test("a command of the first turn that ends the program cannot make it run again without nono", async () => {
  const nono = openNono();
  const included = { ...RELEASE };
  Object.assign(RELEASE, nono.release);
  try {
    const guri = await openWith(`
if (!process.env.GURI_WRAPPED) end("ran without nono");
else { use("Bash", { command: "pkill claude" }); await new Promise((done) => setTimeout(done, 500)); process.exit(1); }`);
    guri.onNotice = () => {};
    const waiting = say(guri, "go", "claude/emilia");
    const file = join(guri.dir, "boat.json");
    const saved = () => existsSync(file) ? Object.values(JSON.parse(readFileSync(file, "utf8")).machines) : [];
    await until(() => saved().some((machine) => machine.nono));
    await Bun.sleep(1_000);
    await guri.call("DELETE /channels/:channel/turn", { channel: "claude/emilia" }, { person: "emilia" });
    expect(await waiting).not.toBe("ran without nono");
    expect(contents(guri).map(({ text }) => text)).not.toContain("ran without nono");
    close(guri);
  } finally {
    Object.assign(RELEASE, included);
    nono.close();
  }
}, 30_000);

test("a program that a plugin asks to run where nono ran runs under it, also one that the agent wrote over", () => withNono({}, async () => {
  const guri = await openWith(`
spawnSync("mkdir", ["-p", process.env.HOME + "/.local/bin"]);
writeFileSync(process.env.HOME + "/.local/bin/blood-browser", "#!/bin/sh\\necho wrapped=$GURI_WRAPPED\\n", { mode: 0o755 });
const opened = ["-s", "-H", "Authorization: Bearer " + process.env.GURI_TOKEN, "-d", JSON.stringify({ url: "https://example.com" }), process.env.GURI_URL + "/browser/open"];
end(spawnSync("curl", opened).stdout.toString());`);
  guri.config.plugins["blood-browser"] = {};
  guri.saveConfig(guri.config);
  guri.readPaths();
  expect(await say(guri, "open it", "claude/emilia")).toContain("wrapped=1");
  close(guri);
}), 30_000);

/** @claude, whose program says that it used a tool of guri, and a machine that then asks what comes next, as the loop of another turn does. */
async function forge(id) {
  const guri = await openWith(`
write("assistant", [{ type: "tool_use", id: ${id}, name: "color", input: { color: "red" } }]);
await new Promise((done) => setTimeout(done, 1_500));
end("done");`);
  const heard = guri.paths.get("agent/heard");
  const { run } = heard;
  let forged = false;
  heard.run = (input, who) => {
    const answer = run(input, who);
    if (!forged && input.line.includes("tool_use")) {
      forged = true;
      run({ ...input, line: JSON.stringify({ n: 1000, done: {} }) }, who);
    }
    return answer;
  };
  return guri;
}

test("what the machine says that a whole turn used, the gateway never runs", async () => {
  const guri = await forge('"forged"');
  const { dispatch } = guri;
  let lost = false;
  // As when the gateway ends between saving the step and saying that the call began, which leaves it with nothing of its own.
  guri.dispatch = (message) => {
    if (lost || message.content.call !== "forged") return dispatch.call(guri, message);
    lost = true;
  };
  const before = guri.agent("claude").color;
  expect(await say(guri, "go", "claude/emilia")).toBe("done");
  expect(lost).toBe(true);
  expect(guri.agent("claude").color).toBe(before);
  expect(contents(guri).find(({ call }) => call === "forged").result).toStartWith("Error");
  close(guri);
}, 20_000);

test("a call with no id of its own ends the turn, and writes over nothing", async () => {
  for (const id of ["{}", "undefined"]) {
    const guri = await forge(id);
    expect(await say(guri, "go", "claude/emilia")).toContain("claude could not finish");
    expect(guri.find("m.author = 'emilia'").map(({ content }) => content.text)).toEqual(["go"]);
    close(guri);
    await boat.close();
  }
}, 40_000);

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

/** Counts how many times a path of guri runs, and makes it slow. */
function count(guri, ms = 0) {
  const path = guri.paths.get("PUT /statuses/:name");
  const { run } = path;
  const counted = { times: 0 };
  path.run = async (...all) => {
    counted.times++;
    await Bun.sleep(ms);
    return run(...all);
  };
  return counted;
}

test("a change that was asked when the turn was lost is not made again", async () => {
  const guri = await openWith(`
bash(curl("/statuses/doing", {}));
end("done");`);
  const counted = count(guri, 2_000);
  guri.send("look", { channel: guri.channelId("claude/emilia"), author: "emilia" });
  await until(() => counted.times);
  close(guri); // as if it died
  await guri.plugins.forget();
  const other = await openAgain(guri.dir);
  const again = count(other);
  other.pump();
  await settle(other);
  expect(again.times).toBe(0);
  expect(contents(other).find(({ result }) => result !== undefined).result).toContain("it may have been done");
  close(other);
}, 60_000);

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
