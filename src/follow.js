/**
 * Passes on what in-machine.js writes, in the machine of a bot. It starts it, which it says with a line, or finds the one of the same turn that goes on
 * since before the gateway closed: then it begins with the last thing that it asked.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const LOOK_MS = 50;
const home = dirname(process.argv[1]);
const [folder, chunk] = [join(home, "turn"), Buffer.alloc(65_536)];
const [out, errors, saved] = ["out", "errors", "pid"].map((name) => join(folder, name));
let pid = existsSync(saved) && Number(readFileSync(saved, "utf8"));
let seen = 0;

// The files of a turn can stay when its machine stops, and then another program can have its number.
function lives() {
  try { return process.kill(pid, 0) && (!existsSync("/proc/self") || readFileSync(`/proc/${pid}/cmdline`, "utf8").includes(folder)); } catch { return false; }
}

if (pid && lives()) seen = readFileSync(out).lastIndexOf("\n", -2) + 1;
else {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder);
  const program = spawn(process.execPath, [join(home, "in-machine.js"), folder], { stdio: ["ignore", openSync(out, "a"), openSync(errors, "a")], detached: true });
  program.unref();
  pid = program.pid;
  writeFileSync(saved, String(pid));
  process.stdout.write('{"began":true}\n');
}
process.on("SIGTERM", () => {
  if (lives()) process.kill(pid, "SIGTERM"); // it can take a while, and what comes after it has to find it gone
  process.exitCode = 143;
});

const from = openSync(out, "r");
for (let alive = true; alive; await sleep(LOOK_MS)) {
  alive = lives();
  for (let size; (size = readSync(from, chunk, 0, chunk.length, seen)); seen += size) process.stdout.write(Buffer.from(chunk.subarray(0, size)));
}
if (existsSync(errors)) process.stderr.write(readFileSync(errors)); // it did not get to its end, where it takes the folder away
