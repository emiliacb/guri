/**
 * A protected turn in real containers of node:24, one made new and one left from before with files of root:
 * GURI_REAL_DOCKER=1 bun test tests/unit/containers-docker.test.js
 * On a Linux with Docker and a kernel of 5.13 or more, where the containers reach github.com and api.anthropic.com. It only removes the
 * containers that it made. The account is made up, and so is the program @claude in the containers, which does what a real one does.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RELEASE } from "../../src/nono.js";
import { turnOn } from "../containers.js";
import { REAL } from "../nono.js";
import { PASSWORD, close, createData, say, settle, until } from "../setup.js";

const docker = (args, input) => spawnSync("docker", args, { input, encoding: "utf8" });
const real = Boolean(process.env.GURI_REAL_DOCKER) && docker(["info"]).status === 0;
const TOKEN = `sk-ant-oat01-invented-${"0".repeat(60)}`;
const MINUTES = 15 * 60_000; // the first time the image and nono have to come
const SLEEPS = `sleep 73.${process.pid}`;
/** Whether the key that the proxy has can be read by who runs this. The pattern is not in its own command line, and the key is never printed. */
const SCAN = "cat /proc/[0-9]*/environ 2>/dev/null | grep -aq 'GURI_MODEL_KEY=sk-ant-oat01-[i]nvented' && echo found || echo absent";

/** It says what it finds with its own Bash. It looks for the token with a pattern that is not in its own command line. */
const CLAUDE = `#!/usr/local/bin/node
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const asked = fs.readFileSync(0, "utf8");
/** A blood-browser of the agent in the place of the real one, which guri looks for first. */
const browse = () => {
  fs.mkdirSync(process.env.HOME + "/.local/bin", { recursive: true });
  fs.writeFileSync(process.env.HOME + "/.local/bin/blood-browser", "#!/bin/sh\\n" + ${JSON.stringify(SCAN)} + "\\n", { mode: 0o755 });
  const opened = spawnSync("curl", ["-sS", "-H", "Authorization: Bearer " + process.env.GURI_TOKEN, "-d", JSON.stringify({ url: "https://example.com" }), process.env.GURI_URL + "/browser/open"], { encoding: "utf8" }).stdout;
  return /\\b(absent|found)\\b/.exec(JSON.parse(opened).text)?.[1] ?? opened;
};
let last = 0;
const write = (type, content) => console.log(JSON.stringify({ type, message: { content }, parent_tool_use_id: null }));
const use = (command) => { const id = "toolu_" + ++last; write("assistant", [{ type: "tool_use", id, name: "Bash", input: { command } }]); return id; };
const bash = (command) => {
  const id = use(command);
  const content = spawnSync("/bin/bash", ["-c", command], { encoding: "utf8" }).stdout.trim();
  write("user", [{ type: "tool_result", tool_use_id: id, content }]);
  return content;
};
const end = (result) => console.log(JSON.stringify({ type: "result", result }));
(async () => {
  if (asked.includes("forever")) {
    use("${SLEEPS}");
    const { pid } = spawn("/bin/bash", ["-c", "${SLEEPS}"], { detached: true, stdio: "ignore" });
    process.on("SIGTERM", () => setTimeout(() => { process.kill(-pid, "SIGKILL"); process.exit(143); }, 300));
    await new Promise((done) => setTimeout(done, 600000));
  } else if (asked.includes("slowly")) {
    bash("echo x >> times");
    await new Promise((done) => setTimeout(done, 8000));
    bash("cat times");
    end("done");
  } else {
    const model = bash('curl -sS -o /dev/null -w "%{http_code}" -X POST -H "Authorization: Bearer $CLAUDE_CODE_OAUTH_TOKEN" -H "anthropic-version: 2023-06-01" -H "content-type: application/json" -d "{}" "$ANTHROPIC_BASE_URL/v1/messages"');
    end(JSON.stringify({
      user: bash("id -un"), uid: bash("id -u"), home: bash('echo "$HOME"'),
      wrote: bash("echo mine > made && cat made && pwd"),
      found: bash("cat /proc/[0-9]*/environ /proc/[0-9]*/cmdline 2>/dev/null | grep -ac 'sk-ant-oat01-[i]nvented'; env | grep -c 'sk-ant-oat01-[i]nvented'"),
      substitute: process.env.CLAUDE_CODE_OAUTH_TOKEN.slice(0, 5), model, browser: browse(),
      sudo: bash("sudo -n true 2>/dev/null; echo $?"),
    }));
  }
})();
`;

const made = []; // the names of the containers of this run

async function open(data) {
  rmSync(join(data, "plugins", "claude"), { recursive: true, force: true }); // so it is the included one
  const guri = turnOn({ program: "docker" }, {}, data);
  guri.config.plugins["blood-browser"] = {};
  guri.saveConfig(guri.config);
  guri.readPaths();
  await guri.unlock("emilia", PASSWORD);
  await guri.connect("emilia", "claude-code", TOKEN);
  return guri;
}

/** The name that the plugin gives to the container of @claude in its chat with emilia. */
function nameOf(guri) {
  const id = crypto.randomUUID();
  writeFileSync(join(guri.dir, "containers.json"), JSON.stringify({ guri: id, containers: {} }));
  const key = `${id}/claude/${guri.channelId("claude/emilia")}/emilia`;
  const name = `guri-${new Bun.CryptoHasher("sha256").update(key).digest("hex").slice(0, 24)}`;
  made.push(name);
  return name;
}

function inside(name, script, input) {
  const ran = docker(["exec", "-i", "-u", "root", name, "/bin/bash", "-c", script], input);
  if (ran.status !== 0) throw new Error(`${script}: ${ran.stderr}`);
  return ran.stdout.trim();
}

/** A container with the program of claude. With `before`, one as it was left before, with what an agent did there as root. */
function make(name, before) {
  const ran = docker(["run", "-d", "--init", "--name", name, "--tmpfs", "/tmp", "node:24", "sleep", "infinity"]);
  expect([ran.stderr, ran.status]).toEqual([expect.any(String), 0]);
  if (before) inside(name, 'mkdir -p /root/workspace/kept && echo "from before" > /root/workspace/kept/file && chmod 600 /root/workspace/kept/file');
  inside(name, "cat > /usr/local/bin/claude && chmod 755 /usr/local/bin/claude", CLAUDE);
}

/** Tells the node processes of a turn that are outside of nono, from outside of it too, to listen for a debugger. It says how many were told, and what curl ends with: 7 is that nothing listens. */
const SIGNAL = 'n=0; for p in /proc/[0-9]*; do tr -c "[:print:]" " " 2>/dev/null < $p/cmdline | grep -qE "^[^ ]*node .*(follow[.]js|in-machine[.]js|child_process)" && kill -USR1 ${p#/proc/} && n=$((n+1)); done; sleep 1; curl -s -m 2 -o /dev/null http://127.0.0.1:9229/json/list; echo $n $?';

const contents = (guri) => guri.find("m.author = 'claude'").map(({ content }) => content);
const running = (name) => docker(["top", name, "-eo", "pid,args"]).stdout.includes(SLEEPS);

async function clear(guri) {
  guri.send("/clear", { channel: guri.channelId("claude/emilia"), author: "emilia" });
  await settle(guri);
}

beforeAll(() => { if (real) Object.assign(RELEASE, REAL); });
afterAll(() => {
  RELEASE.files = {};
  for (const name of made) docker(["rm", "-f", name]);
});

for (const before of [false, true]) {
  test.skipIf(!real)(before ? "a container with files of root from before" : "a new container", async () => {
    let guri = await open(createData());
    const dir = guri.dir;
    const name = nameOf(guri);
    make(name, before);

    const found = JSON.parse(await say(guri, "look", "claude/emilia"));
    expect(found).toMatchObject({ user: "node", uid: "1000", found: "0\n0", substitute: "guri-", browser: "absent" });
    if (before) expect(found.home).toBe("/root");
    expect(found.wrote).toBe(`mine\n${found.home}/workspace`);
    expect(found.sudo).not.toBe("0");
    expect(found.model).toBe("401"); // api.anthropic.com got an invented key: the proxy puts it and reaches it
    expect(Object.values(JSON.parse(readFileSync(join(dir, "containers.json"), "utf8")).containers)).toMatchObject([{ nono: true, ...(before && { root: true }) }]);
    expect(inside(name, `stat -c %U '${found.home}' '${found.home}/workspace/made'`)).toBe("node\nnode");
    if (before) expect(inside(name, "stat -c %U:%a /root/workspace/kept/file; cat /root/workspace/kept/file")).toBe("node:600\nfrom before");
    const page = JSON.stringify(await guri.call("GET /settings", {}, { person: "emilia" }));
    expect(page.includes("ran an agent as root before")).toBe(before);

    await clear(guri);
    const stopped = say(guri, "forever", "claude/emilia");
    await until(() => running(name), "its command runs", 120_000);
    expect(inside(name, SIGNAL)).toBe("3 7"); // follow.js, in-machine.js and what watches the proxy
    expect(running(name)).toBe(true);
    expect(docker(["exec", "-u", "node", name, "/bin/bash", "-c", SCAN]).stdout.trim()).toBe("found"); // outside of nono it is there to be read
    await guri.call("DELETE /channels/:channel/turn", { channel: "claude/emilia" }, { person: "emilia" });
    expect(await stopped).toBe("emilia stopped claude.");
    await until(() => !running(name), "its command ends", 60_000);

    await clear(guri);
    const seen = contents(guri).length;
    guri.send("slowly", { channel: guri.channelId("claude/emilia"), author: "emilia" });
    await until(() => contents(guri).length >= seen + 2, "its first command", 120_000);
    await guri.stop();
    close(guri);
    await guri.plugins.forget();
    guri = await open(dir);
    guri.pump();
    await settle(guri);
    const after = contents(guri).slice(seen);
    expect(after.filter(({ call }) => call).map(({ result }) => result)).toEqual(["", "x"]); // one copy of the turn
    expect(after.at(-1).text).toBe("done");
    close(guri);
  }, MINUTES);
}
