/**
 * The real nono, which it downloads, on a Linux of 5.13 or more: GURI_REAL_NONO=1 bun test tests/unit/nono-linux.test.js
 * The model is a server on this computer and the keys are made up. Run it as a user that has sudo with no password, or that check says nothing.
 */
import { expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { protect, RELEASE } from "../../src/nono.js";

const real = process.platform === "linux" && Boolean(process.env.GURI_REAL_NONO);

test.skipIf(!real)("a command cannot read a key, and the program of a model reaches it through the proxy", async () => {
  const [home, dir] = ["home", "dir"].map((name) => mkdtempSync(`/var/tmp/guri-test-${name}-`)); // outside /tmp, which a command can write
  const { HOME } = process.env;
  process.env.HOME = home;
  const key = "made-up-real-key";
  const asked = [];
  const model = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (request) => (asked.push([new URL(request.url).pathname, request.headers.get("authorization")]), new Response("ok")) });
  const holder = spawn("sleep", ["60"], { env: { ...process.env, KEY: key } });
  try {
    expect(spawnSync("sudo", ["-n", "true"]).status).toBe(0);
    const guard = await protect({ ...RELEASE, dir }, `${dir}/turn`);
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

    // A socket of a program that is outside of the sandbox is how to leave it.
    const socket = Bun.listen({ unix: `${dir}/outside.sock`, socket: { data() {} } });
    expect((await run(`node -e 'require("net").connect("${dir}/outside.sock").on("connect", () => process.exit(0)).on("error", () => process.exit(1))'`)).code).toBe(1);
    socket.stop(true);
    expect((await run("systemd-run --user --wait true")).code).not.toBe(0);

    const { url, substitute } = await guard.proxy({ upstream: `http://127.0.0.1:${model.port}`, header: "Authorization", format: "Bearer {}" }, key);
    const post = `curl -s -o /dev/null -w '%{http_code}' -X POST -H "Authorization: Bearer $SUBSTITUTE" $URL`;
    const env = { SUBSTITUTE: substitute, URL: url };
    expect((await run(`${post}/v1/messages?beta=true`, env)).out).toBe("200");
    expect(asked).toEqual([["/v1/messages", `Bearer ${key}`]]);
    expect((await run(`${post}/api/oauth/profile`, env)).out).toBe("403");
    expect((await run(`${post}/v1/messages`, { ...env, SUBSTITUTE: "guess" })).out).toBe("401");
    guard.close();
    await Bun.sleep(200);
    expect(spawnSync("pgrep", ["-f", "nono proxy"]).status).not.toBe(0);
  } finally {
    holder.kill();
    model.stop(true);
    process.env.HOME = HOME;
    for (const folder of [home, dir]) rmSync(folder, { recursive: true, force: true });
  }
}, 180_000);
