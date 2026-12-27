/**
 * The program that runs a turn inside the machine of a bot, with the loop of loop.js and node. It asks the gateway by writing a line with a
 * number, and finds what it answers in a file of its folder with that number, so the machine needs no way to reach the gateway and has no key of it.
 * It goes on while the gateway is closed: follow.js passes on what it writes.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { loop } from "./loop.js";

const AGAIN_MS = 30_000; // what is not answered is asked again: the gateway can have closed in the middle
const LOOK_MS = 50;
const folder = process.argv[2];
const running = new Set();
let last = 0;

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

/** What the gateway answered and nobody read can have a token of the environment of a command. */
function end(code) {
  rmSync(folder, { recursive: true, force: true });
  process.exit(code);
}

process.on("SIGTERM", () => {
  running.forEach(kill);
  end(143);
});
await loop(ask, run);
process.stdout.write('{"over":true}\n');
end(0); // what a command left in the background does not keep it here
