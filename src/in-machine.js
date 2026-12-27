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
    process.stdout.write(`${JSON.stringify({ n, done: sent })}\n`);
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

let ran = process.env.GURI_NONO === "ran"; // nono worked in this machine before, and the gateway keeps it
let stopping = false;

/** Told once, when something did its work under nono: from then on nothing runs here without it. */
function worked() {
  if (ran) return;
  ran = true;
  tellNote();
}

/** nono if this machine can have it: where it never worked, the turn goes on as without it. */
async function protection() {
  try {
    return await protect(JSON.parse(readFileSync(join(folder, "..", "nono.json"), "utf8")), folder, ran);
  } catch (error) {
    tellNote(error.message);
    if (!error.broken) return;
    process.stdout.write(`${JSON.stringify({ fatal: error.message })}\n`); // the turn ends with it, and it is not tried again
    end(1);
  }
}

/** Says in the state of the machine whether the keys are hidden from the agent, or why not. */
function tellNote(why) {
  process.stdout.write(`${JSON.stringify({ note: why ? `The keys are not hidden from this agent here: ${why}` : "", ran: !why })}\n`);
}

/** The same as runProgram() in gateway.js. */
function run({ command, env, seconds, maxChars }) {
  return new Promise((done, fail) => {
    const inside = { command, env: { ...process.env, ...env } };
    const { command: [name, ...args], env: given } = guard?.wrap(command, inside.env) ?? inside;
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
      if (guard) worked();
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
  const env = { GURI_URL: `http://127.0.0.1:${server.address().port}`, GURI_TOKEN: token };
  /** Changes the program that is going to run, which loop() reads after it too: what it prints is cleaned of the token. */
  return (program) => {
    for (const secret of program.hide) hide.add(secret);
    return Object.assign(program, { env: { ...program.env, ...env }, hide: [...program.hide, token] });
  };
}

/**
 * Runs the program of an agent that does the whole turn, and tells the gateway each line of the ones that it reads. Where nono never worked, the
 * program can still fail under it: then nothing of it was told or done, and it runs again as where there is no nono.
 */
async function runWhole(program) {
  if (!guard || ran) return attempt(program, guard);
  const held = []; // its lines, until one shows that it works under nono
  const first = await attempt(program, guard, held).catch(({ message }) => ({ output: message }));
  if (ran || stopping) return first;
  guard.close(); // its proxy, which has the key
  const why = String(held.at(-1)?.result ?? (first.output.trim() || "the program did nothing under it"));
  tellNote(program.hide.reduce((rest, secret) => rest.replaceAll(secret, "[a secret]"), why).slice(-300));
  return attempt(program);
}

async function attempt({ command, env, input, only, hide, maxChars, credential }, guard, held) {
  const own = { ...process.env, ...env };
  if (guard && credential) {
    const { url, substitute } = await guard.proxy(credential, own[credential.env]);
    Object.assign(own, { [credential.env]: substitute, [credential.base]: url });
  }
  const { command: [name, ...args], env: given } = guard?.wrap(command, own) ?? { command, env: own };
  const program = spawn(name, args, { env: given, stdio: ["pipe", "pipe", "pipe"], detached: true });
  const ended = new Promise((done, fail) => program.on("error", fail).on("close", (code) => done(code ?? 137)));
  ended.catch(() => {}); // it can fail while a line is told
  running.add(program);
  let output = "";
  program.stderr.setEncoding("utf8").on("data", (text) => { output = (output + text).slice(-maxChars); });
  program.stdin.on("error", () => {}).end(input);
  reading: for await (const text of createInterface({ input: program.stdout })) {
    const line = text.startsWith("{") ? readClean(text, hide) : {};
    if (!only.includes(line.type)) continue;
    let told = [line];
    if (held && !ran) {
      held.push(line);
      // The model asks for a command, which is about to run and could end the program, or it ended well. A text alone can be an error.
      const runs = line.type === "assistant" && line.message?.content?.some?.(({ type }) => type === "tool_use");
      if (!(runs || line.type === "user" || (line.type === "result" && !line.is_error))) continue;
      worked();
      told = held;
    }
    for (const one of told) {
      if (!(await ask({ line: one })).stop) continue;
      await stop(program);
      break reading;
    }
  }
  try { return { output, code: await ended }; } catch ({ message }) {
    return { output: `${name} could not start in this machine: ${message}`, code: 127 };
  } finally { running.delete(program); }
}

/** What the gateway answered and nobody read can have a token of the environment of a command. */
function end(code) {
  guard?.close();
  rmSync(folder, { recursive: true, force: true });
  process.exit(code);
}

let guard;
process.on("SIGTERM", async () => {
  stopping = true;
  await Promise.all([...running].map((program) => program.stdin ? stop(program) : kill(program)));
  end(143);
});
guard = await protection();
const withApi = await serveApi();
await loop(ask, (program) => program.only ? runWhole(withApi(program)) : run(withApi(program)));
process.stdout.write('{"over":true}\n');
end(0); // what a command left in the background does not keep it here
