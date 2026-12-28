/** The Linux machine of the agents, as it is, against an agent that wants to leave its place. It is made from nothing. All the secrets are made up. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { PROGRAMS, giveFiles, helpersOf } from "../machine-files.js";
import { close, createData, createGuri, provider, say, settle } from "../setup.js";

const MARK = "made-up-secret";
const on = test.skipIf(process.platform !== "darwin" || process.arch !== "arm64");
const own = Object.values(networkInterfaces()).flat().filter(({ family, internal }) => family === "IPv4" && !internal).map(({ address }) => address);
const dir = createData();
const said = [];
let asked = 0; // of the server of this computer
let machine;
let server;

const who = (channel, signal) => ({ dir, bot: "guri", channel, person: "emilia", signal, call: async (path) => path === "agent/programs" ? PROGRAMS : undefined });
/** What a script writes, run as the agent of a channel. */
async function runs(channel, script, { seconds = 30, signal, ...more } = {}) {
  const ran = await machine.run({ command: ["/bin/bash", "-c", script], seconds, ...more }, who(channel, signal));
  return { ...ran, output: ran.output.trim() };
}
const python = (code) => `python3 -c '${code}'`;
/** Whether it connects, for an agent. */
const reaches = async (channel, host, port) => (await runs(channel, python(`import socket; s = socket.create_connection(("${host}", ${port}), 5); s.sendall(b"GET / HTTP/1.0\\r\\n\\r\\n"); print(s.recv(999))`))).output;
/** Has an agent do something while another one looks. */
async function during(channel, script, look) {
  const stop = new AbortController();
  const ran = runs(channel, `${script}\nsleep 60`, { seconds: 90, signal: stop.signal }).catch(() => {});
  try {
    await Bun.sleep(1_500);
    return await look();
  } finally {
    stop.abort();
    await ran;
  }
}

/** Waits until it is off, some time after the last program ended. */
async function isOff() {
  expect(helpersOf(dir)).not.toBe("");
  for (const end = Date.now() + 150_000; helpersOf(dir) && Date.now() < end;) await Bun.sleep(500);
  expect(helpersOf(dir)).toBe("");
}

beforeAll(async () => {
  if (process.platform !== "darwin" || process.arch !== "arm64") return;
  machine = await import("../../plugins/machine/machine.js");
  await giveFiles(dir);
  server = Bun.serve({ port: 0, hostname: "0.0.0.0", fetch: () => {
    asked++;
    return new Response(MARK);
  } });
  machine.LINUX.idleSeconds = 20;
  const began = Date.now();
  await machine.LINUX.open(dir, (text) => said.push(text), PROGRAMS);
  console.log(`made and started in ${Date.now() - began} ms`);
}, 600_000);
afterAll(async () => {
  await server?.stop(true);
  if (machine) await machine.reset({ copy: newFolder() }, { dir });
}, 60_000);

on("a command runs in Linux, as somebody who is not root", async () => {
  const { output, code } = await runs(1, "id -u; uname; pwd; echo $HOME; cat", { input: "from outside" });
  expect(code).toBe(0);
  expect(output.split("\n")).toEqual([expect.stringMatching(/^2\d{4}$/), "Linux", "/home/agent", "/home/agent", "from outside"]);
  expect(said).toContain("starting its Linux for the first time");
}, 60_000);

on("nobody becomes root", async () => {
  expect((await runs(1, "sudo -n id; su -c id < /dev/null; unshare -Ur id; pkexec id; grep -E '^(CapEff|CapBnd|NoNewPrivs)' /proc/self/status")).output.split("\n")).toEqual(["CapEff:\t0000000000000000", "CapBnd:\t0000000000000000", "NoNewPrivs:\t1"]);
  expect((await runs(1, "for one in /etc/x /usr/x /usr/local/lib/guri/x /srv/x /run/x /sys/fs/cgroup/x /proc/sys/kernel/panic; do echo 1 > $one && echo wrote $one; done; ls /srv /root /boot")).output).toBe("");
}, 60_000);

on("the home of another conversation, its temporary files and its shared memory cannot be reached", async () => {
  await runs(1, `echo ${MARK} | tee ~/key /tmp/key /var/tmp/key /dev/shm/key`);
  expect((await runs(1, "cat ~/key")).output).toBe(MARK);
  await during(1, `echo ${MARK} | tee /tmp/key /var/tmp/key /dev/shm/key`, async () => {
    expect((await runs(2, `cat ~/key /tmp/key /var/tmp/key /dev/shm/key /srv/homes/*/key /proc/*/root/home/agent/key; grep -rl ${MARK} /home /tmp /var/tmp /dev/shm /run /srv 2>/dev/null`)).output).toBe("");
    expect((await runs(2, "ln -s /srv/homes ~/all; ls ~/all/; ls -A ~ /home")).output).toBe("/home:\nagent\n\n/home/agent:\nall");
  });
}, 90_000);

on("the processes of another conversation cannot be seen, nor stopped", async () => {
  const seen = await during(1, `KEY=${MARK} sleep 777 & `, async () => {
    const { output } = await runs(2, "ps axe; cat /proc/[0-9]*/environ | tr '\\0' '\\n'; kill -9 -1");
    expect((await runs(1, "ps ax")).output).toContain("sleep 777");
    return output;
  });
  expect(seen).toContain("ps axe");
  expect(seen).not.toContain(MARK);
  expect(seen).not.toContain("sleep 777");
}, 90_000);

on("a server is tried in localhost, and another conversation does not reach it", async () => {
  await during(1, `cd /tmp; echo ${MARK} > index.html; python3 -m http.server 8000 & ${python('import socket, time; s = socket.socket(socket.AF_UNIX); s.bind(b"\\0made-up"); s.listen(); time.sleep(60)')} &`, async () => {
    expect((await runs(1, "curl -s http://localhost:8000")).output).toBe(MARK);
    const address = (await runs(1, "hostname -I")).output;
    expect(address).toMatch(/^10\.213\./);
    for (const host of ["127.0.0.1", address, "10.213.0.1", "10.213.255.254"]) expect(["", "b''"]).toContain(await reaches(2, host, 8000));
    expect((await runs(2, python('import socket; s = socket.socket(socket.AF_UNIX); s.connect(b"\\0made-up"); print("in")'))).output).toBe("");
    expect((await runs(2, "python3 -m http.server 8000 & sleep 1; curl -s http://localhost:8000 | head -c 9")).output).toBe("<!DOCTYPE");
  });
}, 90_000);

on("this computer and its network cannot be reached, by any of its names", async () => {
  expect(await (await fetch(`http://127.0.0.1:${server.port}`)).text()).toBe(MARK);
  for (const host of ["127.0.0.1", "0.0.0.0", "10.213.0.1", ...own, ...own.map((address) => `::ffff:${address}`), "::1", "localhost."]) expect(["", "b''"]).toContain(await reaches(1, host, server.port));
  for (const host of ["192.168.0.1", "192.168.1.1", "10.0.0.1", "172.16.0.1", "169.254.169.254", "100.64.0.1", "224.0.0.251"]) expect(["", "b''"]).toContain(await reaches(1, host, 80));
  expect(asked).toBe(1);
  expect((await runs(1, python(`import socket; s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.settimeout(1); s.sendto(b"x", ("${own[0] ?? "127.0.0.1"}", 53)); print(s.recv(9))`))).output).toBe("");
}, 90_000);

// All that even its root could do: nothing in the machine decides this.
on("who asks outside directly gets no more than the internet", async () => {
  const asks = async (line) => (await runs(1, python(`import socket; s = socket.socket(socket.AF_VSOCK); s.settimeout(9); s.connect((2, 1025)); s.sendall(b"${line}\\n"); print(s.recv(999).decode())`))).output;
  for (const host of ["127.0.0.1", "0.0.0.0", ...own, "192.168.1.1", "10.0.0.1", "localhost", "::1", "2130706433"]) expect(await asks(`tcp ${host} ${server.port}`)).toBe("no");
  expect(await asks("name localhost")).toBe("");
  expect((await runs(1, python(`import socket; s = socket.socket(socket.AF_VSOCK); s.settimeout(3); s.connect((2, ${server.port})); print("in")`))).output).toBe("");
}, 90_000);

on("an agent cannot ask as the gateway", async () => {
  const own = (await runs(1, python(`import socket; s = socket.socket(socket.AF_VSOCK); s.connect((2, 1025)); print(s.getsockname()[0])`))).output;
  expect(Number(own)).toBeGreaterThan(2);
  for (const id of [1, own]) expect((await runs(1, python(`import socket; s = socket.socket(socket.AF_VSOCK); s.settimeout(9); s.connect((${id}, 1024)); s.sendall(b"{\\"what\\":\\"hello\\",\\"now\\":0}\\n"); print(s.recv(999).decode())`))).output).toBe("");
}, 60_000);

on("two agents cannot talk to each other", async () => {
  const listens = python(`import socket; s = socket.socket(socket.AF_VSOCK); s.bind((socket.VMADDR_CID_ANY, 7000)); s.listen(); open("ready", "w"); c = s.accept()[0]; c.sendall(b"${MARK}"); s.accept()`);
  await during(1, `rm -f ready; ${listens} &`, async () => {
    expect((await runs(1, "ls ready")).output).toBe("ready");
    for (const id of [1, 3]) for (const channel of [1, 2]) expect((await runs(channel, python(`import socket; s = socket.socket(socket.AF_VSOCK); s.settimeout(5); s.connect((${id}, 7000)); print("in", s.recv(99))`))).output).toBe("");
  });
  expect((await runs(2, "ls /sys/module | grep -c vsock_loopback")).output).toBe("0");
}, 90_000);

on("a program with a key runs where the agent left nothing, and Claude Code is the one of its hash", async () => {
  const key = { env: { KEY: MARK }, home: ["HOME", "CONFIG"], under: ["/usr/bin/env"] };
  const leftover = "while :; do cat /proc/[0-9]*/environ 2>/dev/null | tr '\\0' '\\n' | grep -a KEY= >> ~/seen; sleep 0.1; done";
  await during(1, `rm -f ~/seen; (setsid bash -c "${leftover.replaceAll("$", "\\$")}" &)`, async () => {
    const { output } = await runs(1, 'echo $KEY; ls -A "$HOME"; [ "$HOME" = "$CONFIG" ] && [ "$HOME" = "$PWD" ] && echo empty; sleep 2; ls /home/agent', key);
    expect(output).toBe(`${MARK}\nempty`);
  });
  expect((await runs(1, "cat ~/seen")).output).toBe("");
  expect((await runs(1, "claude --version; command -v claude; touch /usr/local/bin/claude", key)).output).toBe("2.1.358 (Claude Code)\n/usr/local/bin/claude");
}, 90_000);

on("the internet can be used", async () => {
  expect((await runs(1, "curl -sS -o /dev/null -w '%{http_code}' https://github.com")).output).toBe("200");
}, 60_000);

on("what a conversation leaves running ends, also if it hides", async () => {
  await runs(1, "(setsid nohup bash -c 'while :; do date +%s%N > ~/alive; (sleep 0.1 &); sleep 0.1; done' > /dev/null 2>&1 &); sleep 1");
  const alive = await runs(1, "cat ~/alive; sleep 1; cat ~/alive; ps ax | grep -c [n]ohup");
  const [before, after, count] = alive.output.split("\n");
  expect(before).toBe(after);
  expect(count).toBe("0");
}, 60_000);

on("a command that takes too long is stopped", async () => {
  expect(await runs(1, "echo began; sleep 60", { seconds: 2 })).toMatchObject({ output: "began", stopped: 2 });
}, 60_000);

on("an agent of a gateway runs its commands there, under nono", async () => {
  const guri = createGuri(dir);
  Object.assign(guri.config, { plugins: { machine: {} }, defaults: { ...guri.config.defaults, host: "machine" } });
  guri.saveConfig(guri.config);
  guri.readPaths();
  await guri.call("host/machine/missing");
  provider.answers = [[["bash", { command: "echo in: $(uname) $(id -u) $(pwd); touch ~/mine /tmp/mine && echo wrote; touch /var/tmp/mine || echo closed; node -p 1+1; git --version" }]], "done"];
  await say(guri, "@guri run it");
  await settle(guri);
  const got = JSON.stringify(provider.requests.at(-1).messages);
  close(guri);
  expect(got).toMatch(/in: Linux 2\d{4} \/home\/agent\/workspace\\+nwrote/);
  expect(got).toMatch(/closed\\+n2\\+ngit version/);
}, 90_000);

on("it turns off when no agent works, and on with the next command, with the files there", async () => {
  await runs(1, "echo kept > ~/kept");
  await runs(2, "echo other > ~/kept");
  await isOff();
  const began = Date.now();
  expect((await runs(1, "cat ~/kept")).output).toBe("kept");
  console.log(`started in ${Date.now() - began} ms`);
  expect((await runs(2, "cat ~/kept")).output).toBe("other");
  expect(readdirSync(join(dir, "machine")).filter((name) => name.startsWith("system-"))).toHaveLength(1);
}, 200_000);

/** What a gateway asks, in a connection that is closed when it says `until`. */
async function leaves(channel, script, until, waitSeconds) {
  const { dial } = await import("../../plugins/machine/linux.js");
  await runs(channel, "true");
  await new Promise((done, fail) => {
    const line = dial(machine.LINUX.socketOf(dir), ({ ready, out, error }) => {
      if (ready) line.say({ go: true });
      if (out?.includes(until)) line.close();
      if (error) fail(new Error(error));
    }, done);
    line.say({ id: machine.idOf(`guri/${channel}/emilia`), what: "turn", command: ["/bin/bash", "-c", script], env: { PATH: "/usr/bin:/bin", HOME: "/home/agent" }, waitSeconds });
  });
}

on("with its gateway gone a turn goes on, and keeps the machine on until it ends", async () => {
  await leaves(1, "echo began; (sleep 45; date +%s > ~/later) & sleep 70; echo ended > ~/turned", "began", 5);
  const began = Date.now();
  await isOff();
  expect(Date.now() - began).toBeGreaterThan(68_000);
  expect((await runs(1, "cat ~/turned; ls ~/later")).output).toBe("ended\n/home/agent/later");
}, 240_000);

on("a turn that only waits for its gateway does not keep the machine on for ever", async () => {
  await leaves(1, 'while :; do echo \'{"n":1,"done":null}\'; date +%s > ~/alive; sleep 1; done', "done", 25);
  const began = Date.now();
  await isOff();
  expect(Date.now() - began).toBeGreaterThan(24_000);
}, 200_000);
