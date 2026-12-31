/**
 * The program of the service of Render as it runs there, with the real nono, which it downloads: as root, on a Linux with Landlock,
 * GURI_REAL_NONO=1 bun test tests/unit/render-linux.test.js. What it writes in the system is only in its own mounts, which go when it ends.
 */
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { commandOf } from "../../src/bash.js";
import { openBucket } from "../bucket.js";
import { newFolder } from "../folders.js";
import { REAL } from "../nono.js";
import { ROOT, newPort } from "../setup.js";

const { START } = await import("../../plugins/render/api.js"); // after setup.js, which is what gives it guri
const real = process.platform === "linux" && process.getuid() === 0 && Boolean(process.env.GURI_REAL_NONO);
const TOKEN = "Bearer made-up";
const [GUEST, OTHER] = ["a", "b"].map((letter) => letter.repeat(24));

async function open(release) {
  const dir = mkdtempSync("/var/tmp/guri-test-render-");
  const secrets = join(dir, "etc", "secrets");
  for (const name of ["etc", "opt", "home"]) mkdirSync(join(dir, `${name}-work`));
  for (const name of ["etc", "opt", "home"]) mkdirSync(join(dir, name));
  mkdirSync(secrets, { mode: 0o700 });
  for (const name of ["main.js", "serve.js"]) copyFileSync(join(ROOT, "plugins/render/service", name), join(secrets, name));
  copyFileSync(join(ROOT, "src/nono.js"), join(secrets, "nono.js"));
  writeFileSync(join(secrets, "nono.json"), JSON.stringify(release));
  const port = newPort();
  const mounts = ["etc", "opt", "home"].map((name) => `mount -t overlay overlay -o lowerdir=/${name},upperdir=${dir}/${name},workdir=${dir}/${name}-work /${name}`);
  const program = Bun.spawn(["unshare", "--mount", "--pid", "--fork", "--kill-child", "--mount-proc", "/bin/sh", "-c", `${mounts.join(" && ")} && mount -t tmpfs tmpfs /var/tmp && exec ${START}`], {
    env: { PATH: process.env.PATH, PORT: String(port), GURI_HASH: createHash("sha256").update(TOKEN).digest("hex"), RENDER_SECRET: "made-up-secret" }, stdout: "inherit", stderr: "inherit",
  });
  const ask = (path, body) => fetch(`http://127.0.0.1:${port}${path}`, { method: body ? "POST" : "GET", headers: { authorization: TOKEN }, body: body && JSON.stringify(body) }).then((response) => response.json());
  while (!await ask("/hello").catch(() => false)) await Bun.sleep(100);
  return {
    run: (id, script, more) => ask("/run/1", { id, command: ["bash", "-c", script], seconds: 60, ...more }),
    async close() {
      program.kill("SIGKILL");
      await program.exited;
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** The real nono, from here: the service of the test cannot use a proxy. */
async function serveReal() {
  const [name] = REAL.files[`${process.platform}-${process.arch}`];
  const archive = await (await fetch(REAL.url + name)).arrayBuffer();
  const files = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response(archive) });
  return { files, release: { ...REAL, url: `http://127.0.0.1:${files.port}/` } };
}

test.skipIf(!real)("each agent has a user of its own, and reaches nothing of another one or of the server", async () => {
  const { files, release } = await serveReal();
  const service = await open(release);
  try {
    expect(await service.run(GUEST, "umask; echo private > ~/note; echo private > /tmp/note; whoami")).toMatchObject({ code: 0, output: `0077\na${GUEST}\n` });
    expect(await service.run(GUEST, "cat ~/note")).toMatchObject({ output: "private\n" });
    expect(await service.run(OTHER, "echo hi; node -e 'console.log(require(\"os\").userInfo().username)'; git init -q r && python3 -c 'print(1)'")).toMatchObject({ code: 0, output: `hi\na${OTHER}\n1\n` });
    const closed = [`cat /home/a${GUEST}/note`, "cat /tmp/note", "cat /proc/1/environ", "cat /proc/$PPID/environ", "ls /var/tmp", `ls /var/tmp/guri-a${OTHER}`, "cat /etc/secrets/main.js", "touch /opt/guri/main.js", "echo x >> /etc/passwd", "kill -9 1", "su -c true", "sudo -n true"];
    for (const script of closed) expect([script, (await service.run(OTHER, script)).code === 0]).toEqual([script, false]);
    expect((await service.run(OTHER, "env")).output).not.toMatch(/made-up|GURI_HASH/);

    // What is of guri itself runs outside of nono, as the same user, and a command cannot read what it was given.
    const own = service.run(OTHER, "sleep 3; id -u", { own: true, env: { SECRET: "made-up-secret" } });
    await Bun.sleep(500);
    expect((await service.run(OTHER, "cat /proc/[0-9]*/environ 2>/dev/null | tr '\\0' '\\n' | grep SECRET")).output).toBe("");
    expect((await own).output).toBe("20001\n");

    // An agent sees the arguments of the programs of another one, but not its environment, which has the text of the command.
    const { command, env } = await commandOf({ channelPath: () => "", call: () => ({}), setting: () => 0 }, "sleep 3 # made-up-text", {});
    const other = service.run(GUEST, "", { command, env });
    await Bun.sleep(1_000);
    const { output } = await service.run(OTHER, "ps -eo args; cat /proc/[0-9]*/environ 2>/dev/null | tr '\\0' '\\n'");
    expect(output).toContain("sleep 3");
    expect(output).toContain("$GURI_COMMAND");
    expect(output).not.toContain("made-up-text");
    await other;

    const from = Date.now();
    expect(await service.run(OTHER, "sleep 30", { seconds: 1 })).toMatchObject({ stopped: 1 });
    expect(Date.now() - from).toBeLessThan(5_000);
    expect((await service.run(OTHER, "ps -eo args | grep -c '[s]leep 30'")).output).toBe("0\n");
    await service.run(OTHER, "(sleep 0.1 &) ; exit 0");
    await Bun.sleep(500);
    expect((await service.run(OTHER, "ps -eo stat | grep -c Z")).output).toBe("0\n"); // the shell takes away what ended
  } finally {
    await service.close();
    files.stop(true);
  }
}, 180_000);

test.skipIf(!real)("the home of an agent is copied under nono, and comes back to a new service", async () => {
  const { filesOf } = await import("../../plugins/files/files.js");
  const { files, release } = await serveReal();
  const bucket = openBucket();
  const dir = newFolder();
  const who = { bot: "guri", channel: 1, person: "emilia" };
  const filesIn = (service) => filesOf({ settings: { endpoint: bucket.url, bucket: bucket.name, access_key_id: bucket.id }, key: bucket.secret, dir, run: (program) => service.run(GUEST, "", program) });
  let service = await open(release);
  try {
    await filesIn(service).back(who);
    await service.run(GUEST, "mkdir -p ~/workspace; cd ~/workspace; echo private > note; echo 'echo hi' > run.sh; chmod 700 run.sh; ln -s note link");
    expect(await filesIn(service).copy(who)).toHaveProperty("id");
    await service.close();
    service = await open(release);
    expect(await service.run(GUEST, "cat ~/workspace/note")).toMatchObject({ code: 1 });
    await filesIn(service).back(who);
    expect(await service.run(GUEST, "cd ~/workspace; cat link; ./run.sh; stat -c '%U %a' note")).toMatchObject({ output: `private\nhi\na${GUEST} 600\n` });
  } finally {
    await service.close();
    bucket.close();
    files.stop(true);
  }
}, 180_000);

test.skipIf(!real)("with a nono that starts and closes nothing, nothing runs", async () => {
  const dir = mkdtempSync("/var/tmp/guri-test-nono-");
  writeFileSync(join(dir, "nono"), '#!/bin/sh\nwhile [ "$1" != -- ]; do shift; done; shift; exec "$@"\n', { mode: 0o755 });
  Bun.spawnSync(["tar", "-czf", "nono.tar.gz", "nono"], { cwd: dir });
  const archive = await Bun.file(join(dir, "nono.tar.gz")).bytes();
  const files = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response(archive) });
  const file = ["nono.tar.gz", createHash("sha256").update(archive).digest("hex")];
  const service = await open({ ...REAL, url: `http://127.0.0.1:${files.port}/`, files: { [`${process.platform}-${process.arch}`]: file } });
  try {
    expect(await service.run(GUEST, "echo ran")).toEqual({ refused: expect.stringContaining("Landlock") });
    expect(await service.run(GUEST, "echo ran", { own: true })).toEqual({ refused: expect.stringContaining("Landlock") });
  } finally {
    await service.close();
    files.stop(true);
    rmSync(dir, { recursive: true, force: true });
  }
}, 60_000);
