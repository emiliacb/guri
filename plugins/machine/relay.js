/**
 * What machine.swift is in a Mac, for Linux: it opens the machine of the agents with Firecracker, gives each connection to a file of this computer to its service, and
 * makes the ones that it asks for with the internet. Nobody has to close it: it stops some time after the last connection ends, also if who opened it is gone, once
 * Linux says that nothing runs for an agent. It runs in the folder of the machine, with paths from there: the whole ones can be too long for a socket.
 */
import { dlopen } from "bun:ffi";
import { openSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { configOf } from "./firecracker.js";
import { answer, firstLine, pass } from "./internet.js";

const PORT = 1024;
const OUTSIDE = "vsock_1025"; // where the machine asks for the internet
const MAX_OUTSIDE = 900; // Firecracker has 1023 connections for all, and the gateway needs some
const ENDING_MS = 15_000; // for Linux to stop by itself
const LOCK_EX = 2;
const { idle, socket, ...settings } = JSON.parse(process.argv.at(-1));

/** Whether that program is a Firecracker of this folder. Its file can be another one by now. */
function isOrphan(pid) {
  try { return readFileSync(`/proc/${pid}/comm`, "utf8") === "firecracker\n" && readlinkSync(`/proc/${pid}/cwd`) === process.cwd(); } catch { return false; } // it is of somebody else, or it ended
}

// Two that write in the same disks would break them. The one that waits here opens when the other one ended, and one that was killed leaves its Firecracker.
dlopen("libc.so.6", { flock: { args: ["i32", "i32"], returns: "i32" } }).symbols.flock(openSync("lock", "w", 0o600), LOCK_EX);
for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name) && isOrphan(name))) {
  process.kill(Number(pid), "SIGKILL");
  while (isOrphan(pid)) await Bun.sleep(20);
}

let [open, reaching, used, isEnding] = [0, 0, Date.now(), false];
const clean = () => { for (const path of [socket, "vsock", OUTSIDE]) rmSync(path, { force: true }); };
clean();
writeFileSync("firecracker.json", JSON.stringify(configOf(settings)), { mode: 0o600 });
const listen = (path, heard) => createServer({ allowHalfOpen: true }, (one) => heard(one.on("error", () => {}))).listen(path);
listen(OUTSIDE, (one) => {
  if (reaching >= MAX_OUTSIDE) return one.destroy();
  reaching++;
  one.on("close", () => reaching--);
  void answer(one);
});

const machine = Bun.spawn(["./firecracker", "--no-api", "--config-file", "firecracker.json", "--level", "off"], { env: {}, stdin: "ignore", stdout: "ignore", stderr: "pipe" }); // what the machine writes in its serial port goes to its output
let errors = "";
void (async () => { for await (const part of machine.stderr) errors = (errors + new TextDecoder().decode(part)).slice(-1_000); })();
void machine.exited.then(async (code) => {
  await Bun.sleep(0);
  clean();
  if (code && !isEnding) console.error(`the machine stopped: ${errors.trim() || `Firecracker ended with ${code}`}`);
  process.exit(code && !isEnding ? 1 : 0);
});

/** A connection with the service of the machine, or nothing if its Linux does not listen yet. */
async function dial() {
  const one = connect({ path: "vsock", allowHalfOpen: true }).on("error", () => {});
  one.write(`CONNECT ${PORT}\n`);
  if ((await firstLine(one)).startsWith("OK ")) return one;
  one.destroy();
}

const server = listen(socket, async (client) => {
  used = Date.now();
  open++;
  client.pause().on("close", () => {
    open--;
    used = Date.now();
  });
  const there = await dial();
  if (there) pass(client, there);
  else client.destroy(); // who asks tries again
});

/** Asks Linux to turn itself off. @returns whether it is busy: one that does not answer in time is not */
async function askOff(now) {
  const there = await dial();
  if (!there) return false;
  there.write(`${JSON.stringify({ what: "off", now })}\n`);
  const isBusy = Boolean(await Promise.race([firstLine(there), Bun.sleep(ENDING_MS)])); // it only answers to say so
  there.destroy();
  return isBusy;
}

function stop() {
  if (isEnding) return;
  isEnding = true;
  server.close();
  rmSync(socket, { force: true }); // who comes now opens another one, which waits for the lock of this
  void askOff(true);
  setTimeout(() => machine.kill("SIGKILL"), ENDING_MS);
}
process.on("SIGTERM", stop);
setInterval(async () => {
  if (open || Date.now() - used < idle * 1_000) return;
  used = Infinity; // it is asked once at a time
  if (await askOff()) used = Date.now();
  else stop();
}, 1_000);
