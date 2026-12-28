/**
 * The program that runs a turn inside the machine of a bot, with the loop of loop.js and node. It asks the gateway by writing a line with a
 * number, and finds what it answers in a file of its folder with that number, so the machine needs no way to reach the gateway and has no key of it.
 * It goes on while the gateway is closed: follow.js passes on what it writes.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { loop } from "./loop.js";
import { protect } from "./nono.js";

const AGAIN_MS = 30_000; // what is not answered is asked again: the gateway can have closed in the middle
const LOOK_MS = 50;
const HOST_MS = 500;
const ENDING_MS = 3_000; // less than what the service of a machine can wait before it ends all by force
const MOST_CHARS = 1_000_000; // of the body of a request to the API
const folder = process.argv[2];
const running = new Set();
let last = 0;

/** Asks what is next, or tells something in the middle of a program that does the whole turn. */
async function ask(done) {
  const n = ++last;
  const file = join(folder, String(n));
  for (let sent = done; ; sent = done?.api ? { ...done, again: true } : done) {
    process.stdout.write(`${JSON.stringify({ n, done: sent, ran })}\n`);
    for (const end = Date.now() + AGAIN_MS; Date.now() < end; await sleep(LOOK_MS)) {
      if (!existsSync(file)) continue;
      const { next } = JSON.parse(readFileSync(file, "utf8"));
      rmSync(file);
      return next;
    }
  }
}

/** Lets a program that does the whole turn end the commands that it runs, which are not in its group, and waits for it. */
async function stop(program) {
  const over = new Promise((done) => program.once("close", done));
  try { process.kill(-program.pid, "SIGTERM"); } catch {}
  if (program.exitCode === null && program.signalCode === null) await Promise.race([over, sleep(ENDING_MS)]);
  kill(program);
}

const kill = ({ pid }) => { try { process.kill(-pid, "SIGKILL"); } catch {} }; // the minus sign includes its children, and they can have ended

let ran = process.env.GURI_NONO === "ran"; // nono started in this machine before, and the gateway keeps it

/** nono if this machine can have it: where it never started, the turn goes on as without it, and where it did, never again. */
async function protection() {
  try {
    const guard = await protect(JSON.parse(readFileSync(join(folder, "..", "nono.json"), "utf8")), folder, ran);
    ran = true;
    return guard;
  } catch (error) {
    if (!error.broken) return void process.stdout.write(`${JSON.stringify({ note: error.message, ran: false })}\n`);
    process.stdout.write(`${JSON.stringify({ [error.passing ? "failed" : "fatal"]: error.message })}\n`); // nothing runs, and only what can pass is tried again
    end(1);
  }
}

/** The same as runProgram() in gateway.js. */
function run({ command, env, seconds, maxChars }) {
  return new Promise((done, fail) => {
    const { command: [name, ...args], env: given } = guard?.wrap(command, env) ?? { command, env: { ...process.env, ...env } };
    const ran = { output: "", errors: "" };
    const program = spawn(name, args, { env: given, stdio: ["ignore", "pipe", "pipe"], detached: true });
    running.add(program);
    const late = setTimeout(() => {
      kill(program);
      done({ ...ran, stopped: seconds });
    }, seconds * 1_000);
    for (const [from, to] of [["stdout", "output"], ["stderr", "errors"]]) program[from].setEncoding("utf8").on("data", (text) => { ran[to] = (ran[to] + text).slice(-maxChars); });
    program.on("error", fail);
    program.on("close", (code) => {
      clearTimeout(late);
      running.delete(program);
      done({ ...ran, code: code ?? 137 });
    });
  });
}

/** Reads a JSON without the secrets that this program began with, which the gateway can have changed since then. They are looked for in each text, because in the JSON they can be written in another way. */
const readClean = (json, hide) => JSON.parse(json, (_, value) => typeof value === "string" ? hide.reduce((rest, secret) => rest.replaceAll(secret, "[a secret]"), value) : value);

/**
 * The API of the gateway at a local address, for the programs of this turn, which get it with a token of this turn only. Each request goes to the
 * gateway as what the loop asks, without its headers: who asks is who the turn is for.
 */
async function serveApi() {
  const token = randomBytes(32).toString("base64url");
  const hide = new Set([token]);
  const server = createServer(async (request, response) => {
    const reply = (status, body) => response.writeHead(status, { "content-type": "application/json" }).end(body);
    if (request.headers.authorization !== `Bearer ${token}`) return reply(401, '{"error":"Log in first."}');
    let body = "";
    for await (const chunk of request.setEncoding("utf8")) if ((body += chunk).length > MOST_CHARS) return reply(413, '{"error":"that is too long"}');
    const clean = (text) => [...hide].reduce((rest, secret) => rest.replaceAll(secret, "[a secret]"), text);
    const answered = await ask({ api: { method: request.method, path: clean(request.url), body: clean(body) } });
    reply(answered.status, answered.body);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  guard?.reach(server.address().port);
  const env = { GURI_URL: `http://127.0.0.1:${server.address().port}`, GURI_TOKEN: token };
  /** Changes the program that is going to run, which loop() reads after it too: what it prints is cleaned of the token. */
  return (program) => {
    for (const secret of program.hide) hide.add(secret);
    return Object.assign(program, { env: { ...program.env, ...env }, hide: [...program.hide, token] });
  };
}

/** Runs the program of an agent that does the whole turn, and tells the gateway each line of the ones that it reads. */
async function runWhole({ command, env, input, only, hide, maxChars, credential, keys = [], temporary = [] }) {
  const own = { ...env, ...Object.fromEntries(guard?.temporary ? temporary.map((name) => [name, guard.temporary]) : []) };
  if (guard && credential) {
    const { url, substitute } = await guard.proxy(credential, own[credential.env]);
    Object.assign(own, { [credential.env]: substitute, [credential.base]: url });
  }
  if (guard && keys.some((key) => Object.values(own).some((value) => value.includes(key)))) {
    process.stdout.write(`${JSON.stringify({ fatal: `${command[0]} would get its key where the agent can read it: its plugin has to say it in credential` })}\n`);
    end(1);
  }
  const { command: [name, ...args], env: given } = guard?.wrap([guard.find(command[0]), ...command.slice(1)], own) ?? { command, env: { ...process.env, ...own } };
  const program = spawn(name, args, { env: given, stdio: ["pipe", "pipe", "pipe"], detached: true });
  const ended = new Promise((done, fail) => program.on("error", fail).on("close", (code) => done(code ?? 137)));
  ended.catch(() => {}); // it can fail while a line is told
  running.add(program);
  let output = "";
  program.stderr.setEncoding("utf8").on("data", (text) => { output = (output + text).slice(-maxChars); });
  program.stdin.on("error", () => {}).end(input);
  for await (const text of createInterface({ input: program.stdout })) {
    const line = text.startsWith("{") ? readClean(text, hide) : {};
    if (!only.includes(line.type)) continue;
    if (!(await ask({ line })).stop) continue;
    await stop(program);
    break;
  }
  try { return { output, code: await ended }; } catch ({ message }) {
    return { output: `${name} could not start in this machine: ${message}`, code: 127 };
  } finally { running.delete(program); }
}

/** Ends the turn if the host takes away the file of GURI_WHILE, as one does whose machine is also of other programs, so it does not stop. */
function watchHost() {
  const { GURI_WHILE: path } = process.env;
  delete process.env.GURI_WHILE;
  if (!path) return;
  const look = setInterval(() => {
    if (existsSync(path)) return;
    clearInterval(look);
    process.emit("SIGTERM");
  }, HOST_MS);
}

/** What the gateway answered and nobody read can have a token of the environment of a command. */
function end(code) {
  guard?.close();
  rmSync(folder, { recursive: true, force: true });
  process.exit(code);
}

let guard;
delete process.env.NODE_OPTIONS; // it did its work when this began, and the node of an agent can be too old for it
process.on("SIGTERM", async () => {
  await Promise.all([...running].map((program) => program.stdin ? stop(program) : kill(program)));
  end(143);
});
watchHost();
guard = await protection();
const withApi = await serveApi();
await loop(ask, (program) => program.only ? runWhole(withApi(program)) : run(withApi(program)));
process.stdout.write('{"over":true}\n');
end(0); // what a command left in the background does not keep it here
