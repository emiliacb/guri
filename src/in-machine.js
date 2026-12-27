/**
 * The program that runs a turn inside the machine of a bot, with the loop of loop.js and node. It asks the gateway by writing a line with a
 * number, and finds what it answers in a file of its folder with that number, so the machine needs no way to reach the gateway and has no key of it.
 * It goes on while the gateway is closed: follow.js passes on what it writes.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { loop } from "./loop.js";

const AGAIN_MS = 30_000; // what is not answered is asked again: the gateway can have closed in the middle
const LOOK_MS = 50;
const ENDING_MS = 3_000; // less than what the service of a machine can wait before it ends all by force
const folder = process.argv[2];
const running = new Set();
let last = 0;

/** Asks what is next, or tells something in the middle of a program that does the whole turn. */
async function ask(done) {
  const n = ++last;
  const file = join(folder, String(n));
  for (;;) {
    process.stdout.write(`${JSON.stringify({ n, done })}\n`);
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

/** The same as runProgram() in gateway.js. */
function run({ command: [name, ...args], env, seconds, maxChars }) {
  return new Promise((done, fail) => {
    const ran = { output: "", errors: "" };
    const program = spawn(name, args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], detached: true });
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

/** The address where the program of an agent finds the tools of guri, with MCP. Each one runs in the gateway. */
async function serve(tools, callId, hide) {
  const methods = {
    initialize: ({ protocolVersion }) => ({ protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "guri", version: "1" } }),
    ping: () => ({}),
    "tools/list": () => ({ tools: tools.map(({ name, description, input_schema: inputSchema }) => ({ name, description, inputSchema })) }),
    async "tools/call"({ name: tool, arguments: input = {}, _meta }) {
      const id = _meta?.[callId];
      if (!id) throw new Error("it is not known which call this is");
      let answer;
      while ((answer = await ask({ id, tool, input })).early) await sleep(LOOK_MS);
      const { text, failed } = answer;
      return { content: [{ type: "text", text }], isError: failed };
    },
  };
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request.setEncoding("utf8")) body += chunk;
    if (request.method !== "POST") return response.writeHead(405).end();
    const { id, method, params } = readClean(body, hide);
    if (id === undefined) return response.writeHead(202).end();
    const answer = methods[method] ? { result: await methods[method](params) } : { error: { code: -32601, message: `${method} is not here` } };
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, ...answer }));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${server.address().port}/`;
}

/** Runs the program of an agent that does the whole turn, and tells the gateway each line of the ones that it reads. */
async function runWhole({ command: [name, ...args], env, input, only, tools, callId, hide, maxChars }) {
  const url = await serve(tools, callId, hide);
  const program = spawn(name, args.map((arg) => arg.replaceAll("{tools}", url)), { env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "pipe"], detached: true });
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

/** What the gateway answered and nobody read can have a token of the environment of a command. */
function end(code) {
  rmSync(folder, { recursive: true, force: true });
  process.exit(code);
}

process.on("SIGTERM", async () => {
  await Promise.all([...running].map((program) => program.stdin ? stop(program) : kill(program)));
  end(143);
});
await loop(ask, (program) => program.tools ? runWhole(program) : run(program));
process.stdout.write('{"over":true}\n');
end(0); // what a command left in the background does not keep it here
