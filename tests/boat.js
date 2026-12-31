/**
 * A boat.dev made from what its API says, which never leaves this computer: https://docs.boat.dev/openapi/boat-v1.yaml. Each machine is
 * a folder, and its commands really run there.
 */
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import "./nono.js";
import { machineLines } from "../src/machines.js";
import { seenBy } from "../src/rows.js";
import { newFolder } from "./folders.js";
import { createData, createGuri } from "./setup.js";

/** The one of Linux, which is the first of a group with what it runs. */
export const TIMEOUT = `#!/usr/bin/perl
my (undef, undef, $seconds, @command) = @ARGV;
setpgrp;
my $pid = fork;
if (!$pid) { exec @command or do { print STDERR "$command[0]: command not found\\n"; exit 127 } }
$SIG{ALRM} = sub { kill KILL => -$$ };
alarm $seconds;
waitpid $pid, 0;
exit($? & 127 ? 128 + ($? & 127) : $? >> 8);
`;
const POLL_MS = 500; // of the plugin, between one look at a machine and the next
const { sleep } = Bun;
const QUERY = ["label", "limit", "cursor", "state"];

export function openBoat({ key = "boat_test", startMs = 0 } = {}) {
  const boxes = [];
  const requests = []; // with the ones that failed
  const commands = []; // as they were sent
  const made = new Map(); // by idempotency key
  const programs = new Map(); // the ones in the background, by the id of their process
  const root = newFolder();
  /** What the next requests get: it returns nothing, or an error like { status, code, message, retryable, after }, or "lost" to do it and not answer. */
  const server = { boxes, requests, commands, root, startMs, room: 100, limits: {}, lateMs: 0, fail: () => undefined }; // `room` is how many can be on at once, `limits` what goes over the usual ones, and `lateMs` how long it goes on saying that one that starts again is archived

  const failure = ({ status, code, message = code, retryable = false, after }) => Response.json({ ok: false, type: "sandbox.error", status, code, message, error: { code, message, status, details: { retryable } } }, { status, headers: after ? { "retry-after": String(after) } : {} });
  const shown = ({ stopsAt, readyAt, home, lateUntil, ...box }) => ({ ...box, state: Date.now() < lateUntil ? "archived" : box.state });

  function look(box) {
    if (box.state === "provisioning" && Date.now() >= box.readyAt) box.state = "ready";
    if (box.state === "ready" && Date.now() >= box.stopsAt) box.state = "archived";
    return box;
  }

  const active = () => boxes.filter((box) => ["provisioning", "ready"].includes(look(box).state)).length;
  const full = () => active() >= server.room && failure({ status: 429, code: "limit_reached", message: "too many at once" });

  function begin(box, seconds) {
    Object.assign(box, { state: "provisioning", ttlSeconds: seconds, readyAt: Date.now() + server.startMs, stopsAt: Date.now() + seconds * 1_000 });
    look(box);
  }

  const start = (box, command, env, more) => Bun.spawn(["/bin/bash", "-c", command.replaceAll("/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin", `${join(root, "bin")}:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`).replaceAll("/home/*|/root/*|/tmp/*|/var/tmp/*|/dev/shm/*", `${box.home}/*`).replaceAll("/home/user", box.home).replaceAll("/home/guri", `${box.home}/guri`)], { cwd: box.home, env: { ...env, PATH: `${join(root, "bin")}:/usr/bin:/bin` }, stdout: "pipe", stderr: "pipe", ...more });

  /** One in the background, which keeps all that it writes. */
  function detach(box, { command, env }) {
    const proc = start(box, command, env, { stdin: "ignore", detached: true });
    const one = { proc, box, frames: [], wake: Promise.withResolvers() };
    const add = (frame) => {
      one.frames.push(frame);
      one.wake.resolve();
      one.wake = Promise.withResolvers();
    };
    const pass = async (type) => { let at = 0; for await (const chunk of proc[type]) add({ type, data: new TextDecoder().decode(chunk), at, nextOffset: at += chunk.length }); };
    void Promise.all([pass("stdout"), pass("stderr"), proc.exited]).then(([, , exitCode]) => add({ type: "exit", exitCode }));
    programs.set(String(proc.pid), one);
    return Response.json({ ok: true, type: "command.started", processId: proc.pid });
  }
  const kill = ({ proc }) => { try { process.kill(-proc.pid, "SIGTERM"); } catch {} };

  /** What one in the background writes after some bytes, until it ends or `server.cut` cuts it. */
  function attach({ frames }, url, pid) {
    const from = { stdout: Number(url.searchParams.get("stdoutOffset")), stderr: Number(url.searchParams.get("stderrOffset")) };
    return new Response(new ReadableStream({ async start(to) {
      server.cut = () => { try { to.close(); } catch {} };
      try {
        for (let i = 0; ; i++) {
          while (i >= frames.length) await programs.get(pid).wake.promise;
          const { at, ...frame } = frames[i];
          if (frame.type === "exit" || at >= from[frame.type]) to.enqueue(new TextEncoder().encode(`${JSON.stringify(frame)}\n`));
          if (frame.type === "exit") return to.close();
        }
      } catch {} // it was cut
    } }), { headers: { "content-type": "application/x-ndjson" } });
  }

  function run(box, { command, env, stdin, timeoutSeconds = 30, stream, detached }) {
    commands.push({ box: box.id, command, env, stdin, detached });
    if (detached) return detach(box, { command, env });
    if (!stream) throw new Error("this one only knows how to stream");
    const frames = new TransformStream();
    const writer = frames.writable.getWriter();
    const write = (frame) => writer.write(new TextEncoder().encode(`${JSON.stringify(frame)}\n`)).catch(() => {});

    void (async () => {
      write({ type: "started", commandId: "cmd_1" });
      const dropped = server.drop?.(command, env); // the connection is cut, and the command goes on
      const proc = start(box, command, env, { stdin: stdin === undefined ? "ignore" : new Blob([stdin]), timeout: timeoutSeconds * 1_000 });
      if (dropped) return void sleep(300).then(() => writer.close().catch(() => {})); // after it started
      const pass = async (type) => { for await (const chunk of proc[type].pipeThrough(new TextDecoderStream())) write({ type, data: chunk }); };
      await Promise.all([pass("stdout"), pass("stderr")]);
      const exitCode = await proc.exited;
      write({ type: "exit", exitCode, success: exitCode === 0, timedOut: false });
      writer.close().catch(() => {}); // the plugin can have closed its side
    })();
    return new Response(frames.readable, { headers: { "content-type": "application/x-ndjson" } });
  }

  function answer(method, url, body, headers) {
    const [, , , , id, action, pid, what] = url.pathname.split("/");
    if (headers.get("authorization") !== `Bearer ${key}`) return failure({ status: 401, code: "unauthorized" });
    if (url.pathname.endsWith("/limits")) return Response.json({ ok: true, activeSandboxes: active(), maxActiveSandboxes: server.room, nextStartDollars: 0, starts: { day: { limit: 200, used: 0, remaining: 200 } }, ...server.limits });
    if (method === "GET" && !id) {
      const unknown = [...url.searchParams.keys()].find((name) => !QUERY.includes(name));
      if (unknown) return failure({ status: 400, code: "invalid_query" });
      const wanted = url.searchParams.getAll("label").map((label) => label.split("="));
      return Response.json({ ok: true, sandboxes: boxes.map(look).filter(({ labels }) => wanted.every(([name, value]) => labels[name] === value)).map(shown), pageInfo: { hasMore: false } });
    }
    if (method === "POST" && !id) {
      const once = headers.get("idempotency-key");
      const box = made.get(once) ?? { id: `bx_${String(boxes.length + 2).repeat(8).slice(0, 8)}`, name: body.name, type: body.type, labels: body.labels, monitoring: body.monitoring, noEnv: body.noEnv, createdAt: new Date().toISOString() };
      if (!boxes.includes(box)) {
        if (full()) return full();
        boxes.push(box);
        box.home = join(root, box.id);
        mkdirSync(box.home);
        begin(box, body.ttlSeconds);
        made.set(once, box);
      }
      return Response.json({ ok: true, type: "sandbox.created", sandbox: shown(box) }, { status: 202 });
    }
    const box = boxes.find((one) => one.id === id);
    if (!box) return failure({ status: 404, code: "not_found" });
    look(box);
    if (pid) {
      const program = programs.get(pid);
      if (program?.box !== box || box.state !== "ready") return failure({ status: 404, code: "not_found" });
      if (method === "DELETE") kill(program);
      return what === "stream" ? attach(program, url, pid) : Response.json({ ok: true, running: program.proc.exitCode === null });
    }
    if (method === "GET") return Response.json({ ok: true, sandbox: shown(box) });
    if (method === "PATCH") {
      Object.assign(box, { ttlSeconds: body.ttlSeconds, stopsAt: Date.now() + body.ttlSeconds * 1_000 });
      return Response.json({ ok: true, sandbox: shown(box) });
    }
    if (action === "resume") {
      if (box.expired) return failure({ status: 409, code: "snapshot_data_expired" });
      if (full()) return full();
      begin(box, body.ttlSeconds);
      box.lateUntil = Date.now() + server.lateMs;
      return Response.json({ ok: true, type: "sandbox.resuming", sandbox: shown(box) }, { status: 202 });
    }
    if (action === "stop") {
      Object.assign(box, { state: "archived", stopsAt: 0 });
      return Response.json({ ok: true, type: "sandbox.stopping", sandbox: { ...shown(box), state: "archiving" } }, { status: 202 });
    }
    if (action === "commands") return box.state === "ready" ? run(box, body) : failure({ status: 409, code: "sandbox_not_ready" });
    return failure({ status: 404, code: "not_found" });
  }

  mkdirSync(join(root, "bin"));
  server.program = (name, code) => {
    writeFileSync(join(root, "bin", name), code);
    chmodSync(join(root, "bin", name), 0o755);
  };
  Bun.sleep = (ms) => sleep(ms === POLL_MS ? 20 : ms);
  server.program("timeout", TIMEOUT);
  server.program("sudo", '#!/bin/bash\n[ "$1" = chown ] || exec "$@"'); // nobody is root here, so the owner of a file stays
  server.program("node", `#!/bin/bash\nexec "${process.execPath}" "$@"`);
  const http = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    idleTimeout: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const body = ["GET", "DELETE"].includes(request.method) ? undefined : await request.json().catch(() => undefined);
      requests.push({ method: request.method, path: url.pathname.replace("/api/v1", ""), body });
      const failed = server.fail(requests.at(-1));
      if (failed && failed !== "lost") return failure(failed);
      const response = answer(request.method, url, body, request.headers);
      return failed === "lost" ? failure({ status: 503, code: "unavailable", retryable: true }) : response;
    },
  });
  server.url = `http://127.0.0.1:${http.port}/api/v1`;
  server.close = () => {
    for (const program of programs.values()) kill(program);
    Bun.sleep = sleep;
    return http.stop(true);
  };
  return server;
}

// ─── A guri that uses it ─────────────────────────────────────────────────────────────────────────

/** With the plugin on, and a second bot, helper. */
export function turnOn(boat, options = {}, dir = createData()) {
  const guri = createGuri(dir);
  if (!guri.agent("helper")) guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.config.plugins = { boat: { url: boat.url, ...options } };
  guri.config.defaults.bots = ["guri", "helper"];
  guri.config.defaults.host = "boat"; // without it Auto takes a place that needs no key
  guri.saveConfig(guri.config);
  guri.keys["boat-api-key"] = "boat_test";
  guri.readPaths();
  return guri;
}

export const at = (guri, bot = "guri", channel = "terminal", person = "emilia") => ({ bot, person, channel: guri.channelId(channel), wrote: true });
/** What the core says when a turn starts. */
export const renew = (guri, ...who) => guri.call("agent/wake", {}, at(guri, ...who));
/** What a command writes in the machine of an agent for somebody. */
export const runs = (guri, command, ...who) => guri.call("bash/run", { command }, at(guri, ...who));
export const wake = (guri, ...who) => runs(guri, "true", ...who);
export const RUN = [["bash", { command: "true" }]];

/** What a person sees of the machines of a channel, each time that it changes. */
export function watch(guri, person = "emilia", channel = "terminal") {
  const seen = [];
  const { onChange } = guri;
  guri.onChange = () => {
    onChange();
    const { machines = [] } = seenBy(guri, person).rows.channel.find(({ id }) => id === guri.channelId(channel));
    if (JSON.stringify(machines) !== JSON.stringify(seen.at(-1) ?? [])) seen.push(machines);
  };
  return seen;
}
export const lines = (seen) => machineLines(seen.at(-1).map((one) => ({ ...one, called: one.bot })), Date.now()).map(({ text }) => text);
