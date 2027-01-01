/**
 * The real nono, which it downloads, on a Linux of 5.13 or more: GURI_REAL_NONO=1 bun test tests/unit/nono-linux.test.js
 * The model is a server on this computer and the keys are made up. Run it as a user that has sudo with no password, or that check says nothing.
 */
import { expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { protect } from "../../src/nono.js";
import { REAL } from "../nono.js";

const isRoot = process.getuid?.() === 0;
const real = process.platform === "linux" && !isRoot && Boolean(process.env.GURI_REAL_NONO);

test.skipIf(process.platform !== "linux" || !isRoot)("as root no turn gets a key, whatever nono does", async () => {
  await expect(protect(REAL, "/var/tmp/guri-test-root")).rejects.toMatchObject({ broken: true, message: expect.stringContaining("runs as root") });
});

test.skipIf(!real)("a command cannot read a key, and the program of a model reaches it through the proxy", async () => {
  const [home, dir] = ["home", "dir"].map((name) => mkdtempSync(`/var/tmp/guri-test-${name}-`)); // outside /tmp, which a command can write
  const { HOME, NO_PROXY, no_proxy } = process.env;
  Object.assign(process.env, { HOME: home, NO_PROXY: "localhost,127.0.0.1", no_proxy: "localhost,127.0.0.1" }); // a proxy of the computer is not for the fake model
  const key = "made-up-real-key";
  const asked = [];
  const model = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (request) => (asked.push([new URL(request.url).pathname, request.headers.get("authorization")]), new Response("ok")) });
  const holder = spawn("sleep", ["60"], { env: { ...process.env, KEY: key } });
  try {
    expect(spawnSync("sudo", ["-n", "true"]).status).toBe(0);
    const guard = await protect({ ...REAL, dir }, `${dir}/turn`);
    const run = async (script, env = {}) => {
      const { command: [name, ...args], env: given } = guard.wrap(["bash", "-c", script], { ...process.env, ...env });
      const ran = Bun.spawn([name, ...args], { env: given, cwd: home, stdout: "pipe", stderr: "pipe" });
      return { code: await ran.exited, out: await new Response(ran.stdout).text(), err: await new Response(ran.stderr).text() };
    };

    expect(await run("echo mine > file && cat file && rm file && echo $HOME")).toMatchObject({ code: 0, out: `mine\n${home}\n` });
    for (const script of [`cat /proc/${holder.pid}/environ`, `head -c 1 /proc/${holder.pid}/mem`, `ls ${dir}`, "sudo -n true"]) expect([script, (await run(script)).code === 0]).toEqual([script, false]);
    expect(await run("git init -q r && git -C r -c user.name=a -c user.email=a@b commit -q --allow-empty -m one && node -e 1 && npm --version > /dev/null && ps -e > /dev/null")).toMatchObject({ code: 0 });
    // A command stops what another one before it left.
    const left = (await run("sleep 60 > /dev/null 2>&1 & echo $!")).out.trim();
    expect((await run(`kill ${left}`)).code).toBe(0);

    // A forced stop, of all the group as in-machine.js does it, and a polite one, which lets a program end what it runs in a group of its own.
    const started = (script) => {
      const { command: [name, ...args], env } = guard.wrap(["bash", "-c", script], process.env);
      return spawn(name, args, { env, cwd: home, stdio: "ignore", detached: true });
    };
    const alive = (what) => spawnSync("pgrep", ["-f", what.replace(".", "[.]")]).status === 0; // it is a pattern
    const forced = started("sleep 71.5 & sleep 71.5");
    await Bun.sleep(1_000);
    expect(alive("sleep 71.5")).toBe(true);
    process.kill(-forced.pid, "SIGKILL");
    await Bun.sleep(500);
    expect(alive("sleep 71.5")).toBe(false);

    const polite = started(`exec node -e 'const c=require("child_process").spawn("sleep",["72.5"],{detached:true,stdio:"ignore"});process.on("SIGTERM",()=>setTimeout(()=>{process.kill(-c.pid,"SIGKILL");process.exit()},300))'`);
    await Bun.sleep(1_000);
    expect(alive("sleep 72.5")).toBe(true);
    process.kill(-polite.pid, "SIGTERM");
    await Bun.sleep(3_000);
    expect(alive("sleep 72.5")).toBe(false);

    // A socket of a program that is outside of the sandbox is how to leave it.
    const socket = Bun.listen({ unix: `${dir}/outside.sock`, socket: { data() {} } });
    expect((await run(`node -e 'require("net").connect("${dir}/outside.sock").on("connect", () => process.exit(0)).on("error", () => process.exit(1))'`)).code).toBe(1);
    socket.stop(true);
    expect((await run("systemd-run --user --wait true")).code).not.toBe(0);

    const { url, substitute } = await guard.proxy({ upstream: `http://127.0.0.1:${model.port}`, header: "Authorization", format: "Bearer {}", paths: ["/v1/messages", "/v1/messages/**"] }, key);
    const post = `curl -s -o /dev/null -w '%{http_code}' -X POST -H "Authorization: Bearer $SUBSTITUTE" $URL`;
    const env = { SUBSTITUTE: substitute, URL: url };
    expect((await run(`${post}/v1/messages?beta=true`, env)).out).toBe("200");
    expect(asked).toEqual([["/v1/messages", `Bearer ${key}`]]);
    expect((await run(`${post}/api/oauth/profile`, env)).out).toBe("403");
    expect((await run(`${post}/v1/messages`, { ...env, SUBSTITUTE: "guess" })).out).toBe("401");
    // The real Claude Code, if it is here: its requests arrive with the real key, which it does not have.
    if (Bun.which("claude")) {
      const sse = [["message_start", { message: { id: "m", type: "message", role: "assistant", model: "claude-sonnet-5-6", content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } }], ["content_block_start", { index: 0, content_block: { type: "text", text: "" } }], ["content_block_delta", { index: 0, delta: { type: "text_delta", text: "fake answer" } }], ["content_block_stop", { index: 0 }], ["message_delta", { delta: { stop_reason: "end_turn" }, usage: { output_tokens: 2 } }], ["message_stop", {}]];
      model.reload({ fetch: (request) => (asked.push([new URL(request.url).pathname, request.headers.get("authorization")]), new Response(sse.map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } })) });
      asked.length = 0;
      const claude = await run("claude -p hi < /dev/null", { CLAUDE_CODE_OAUTH_TOKEN: substitute, ANTHROPIC_BASE_URL: url, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" });
      expect(claude.out).toContain("fake answer");
      expect(asked[0]).toEqual(["/v1/messages", `Bearer ${key}`]);
    }
    guard.close();
    await Bun.sleep(200);
    expect(spawnSync("pgrep", ["-f", "nono proxy"]).status).not.toBe(0);
  } finally {
    holder.kill();
    model.stop(true);
    for (const [name, value] of Object.entries({ HOME, NO_PROXY, no_proxy })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    for (const folder of [home, dir]) rmSync(folder, { recursive: true, force: true });
  }
}, 180_000);
