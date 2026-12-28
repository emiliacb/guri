/**
 * A program of containers that is not one, for tests/containers.js: each container is a folder, and its commands really run there. As in the real
 * ones, a command goes on when the one that waits for it is killed, and it only gets the variables that `-e` names.
 */
import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [root, verb, ...args] = process.argv.slice(2);
const fail = (text) => {
  console.error(`Error response from daemon: ${text}`);
  process.exit(1);
};
if (verb === "info") process.exit(existsSync(join(root, "off")) ? 1 : 0); // whether it runs, which is not counted as a call
appendFileSync(join(root, "calls"), `${JSON.stringify([verb, ...args])}\n`);
writeFileSync(join(root, "variables"), JSON.stringify(process.env));
if (existsSync(join(root, "fail"))) fail(readFileSync(join(root, "fail"), "utf8"));
const box = (name) => join(root, "boxes", name);
const isOn = (name) => existsSync(join(box(name), "on"));
const turnOn = (name) => writeFileSync(join(box(name), "on"), "");

if (verb === "start") {
  if (!existsSync(box(args[0]))) fail(`No such container: ${args[0]}`);
  turnOn(args[0]);
  process.exit();
}
if (verb === "run") {
  const name = args[args.indexOf("--name") + 1];
  if (existsSync(box(name))) fail(`the name ${name} is in use`);
  for (const folder of ["home", "tmp"]) mkdirSync(join(box(name), folder), { recursive: true });
  turnOn(name);
  process.exit();
}
if (verb === "stop") {
  const [name] = args;
  if (!existsSync(box(name))) fail(`No such container: ${name}`);
  for (const pid of readdirSync(box(name)).filter((file) => /^\d+$/.test(file))) try { process.kill(-pid, "SIGKILL"); } catch {}
  rmSync(join(box(name), "tmp"), { recursive: true });
  mkdirSync(join(box(name), "tmp"));
  rmSync(join(box(name), "on"), { force: true });
  process.exit();
}

const env = {};
let hasInput = false;
while (args[0].startsWith("-")) {
  const flag = args.shift();
  if (flag === "-i") hasInput = true;
  else if (flag === "-u") args.shift(); // who it runs as is seen in the calls
  else env[args[0]] = process.env[args.shift()];
}
const [name, ...command] = args;
const SYSTEM = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"; // where a test puts its own programs first
if (!isOn(name)) fail(`container ${name} is not running`);
const [home, tmp] = ["home", "tmp"].map((folder) => join(box(name), folder));
const files = ["out", "errors"].map((file) => join(root, `${file}-${process.pid}`));
const proc = Bun.spawn(command.map((word) => word.replaceAll(SYSTEM, `${join(root, "bin")}:${SYSTEM}`).replace(/(\/var)?\/tmp\/guri-(?!test)/g, `${tmp}/guri-`)), { cwd: home, env: { HOME: home, TMPDIR: tmp, PATH: `${join(root, "bin")}:/usr/bin:/bin`, ...env }, stdin: hasInput ? new Blob([await Bun.stdin.text()]) : "ignore", stdout: openSync(files[0], "a"), stderr: openSync(files[1], "a"), detached: true });
writeFileSync(join(box(name), String(proc.pid)), "");
const chunk = Buffer.alloc(65_536);
const all = files.map((file, i) => ({ from: openSync(file, "r"), to: [process.stdout, process.stderr][i], seen: 0 }));
for (let ended = false; !ended; await Bun.sleep(10)) {
  ended = proc.exitCode !== null || proc.signalCode !== null;
  for (const one of all) for (let size; (size = readSync(one.from, chunk, 0, chunk.length, one.seen)); one.seen += size) one.to.write(Buffer.from(chunk.subarray(0, size)));
}
process.exitCode = proc.exitCode ?? 137;
