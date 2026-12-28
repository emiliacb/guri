/**
 * Ends what an agent left running. A process that opens a session of its own is in no group nor family that says whose it is, but it can never
 * leave its sandbox: it is one that can write in the folder of the agent and cannot read the one of the gateway.
 */
import { FFIType, dlopen, ptr } from "bun:ffi";
import { existsSync, readFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

const PATH_NO_REPORT = 1 | 0x40000000;
const MAX_PIDS = 100_000;
const QUIET_MS = 60; // without finding any, and then nothing is left
const BURST_MS = 20; // one that makes another and ends, all the time, is only caught by looking without a pause
const MOST_MS = 5_000;
const ENDING_MS = 5_000; // more than what in-machine.js needs to end after its file goes away
let system;

/** sandbox_check() takes the path as a variable argument, which Apple's arm64 passes in the stack, after the 8 registers. */
function open() {
  const { i32, ptr: pointer, u64 } = FFIType;
  const pids = new Int32Array(MAX_PIDS);
  const pad = process.arch === "arm64" ? [0, 0, 0, 0, 0] : [];
  const { symbols } = dlopen("/usr/lib/libSystem.B.dylib", { sandbox_check: { args: [i32, pointer, i32, ...pad.map(() => u64), pointer], returns: i32 }, proc_listallpids: { args: [pointer, i32], returns: i32 }, getpgid: { args: [i32], returns: i32 }, kill: { args: [i32, i32], returns: i32 } });
  const text = (value) => Buffer.from(`${value}\0`);
  const [write, read] = [text("file-write-data"), text("file-read-data")];
  return {
    all: () => pids.subarray(0, symbols.proc_listallpids(ptr(pids), pids.byteLength)),
    /** Whether a process of this person can write in one folder and cannot read the other. */
    isIn: (folder, closed) => {
      const [mine, other] = [text(folder), text(closed)];
      const says = (pid, operation, path) => symbols.sandbox_check(pid, ptr(operation), PATH_NO_REPORT, ...pad, ptr(path));
      return (pid) => symbols.kill(pid, 0) === 0 && says(pid, read, other) === 1 && says(pid, write, mine) === 0;
    },
    /** With its group, which has the one that it just made. */
    kill(pid) {
      const group = symbols.getpgid(pid);
      if (group > 1 && group !== symbols.getpgid(0)) symbols.kill(-group, 9);
      symbols.kill(pid, 9);
    },
  };
}

/** @param {string} closed the folder of the gateway, which only a sandbox cannot read */
async function killAll(folder, closed) {
  system ??= open();
  const isLeft = system.isIn(folder, closed);
  const began = performance.now();
  let known = new Set([process.pid]); // that are of others: only the new ones are looked at
  for (let last = began; performance.now() - began < MOST_MS; await Bun.sleep(1)) {
    for (const end = performance.now() + BURST_MS; performance.now() < end;) {
      const now = new Set([process.pid]);
      for (const pid of system.all()) {
        if (known.has(pid)) now.add(pid);
        else if (isLeft(pid)) {
          system.kill(pid);
          last = performance.now();
        } else now.add(pid);
      }
      known = now;
    }
    if (performance.now() - last > QUIET_MS) return;
  }
  throw new Error("something that an agent left running did not end");
}

/** The file that says that something of an agent can be running, with whose it is. in-machine.js ends without it. */
export const markOf = (home) => `${home}.on`;
const endingOf = (home) => `${home}.ending`; // the same file, from when it has to end until nothing is left
export const isEnding = (home) => !existsSync(markOf(home)) && existsSync(endingOf(home));
export const keyIn = (home) => readFileSync(isEnding(home) ? endingOf(home) : markOf(home), "utf8");
export const endMark = (home) => { if (existsSync(markOf(home))) renameSync(markOf(home), endingOf(home)); };
const KEEPER = "keeper"; // which gateway has the folder now

/** The agents that something can run for, by their folders in `all`. */
export const marked = (all) => existsSync(all) ? [...new Set(readdirSync(all).filter((name) => /\.(on|ending)$/.test(name)).map((name) => join(all, name.replace(/\.\w+$/, ""))))] : [];

/**
 * Ends all that runs for an agent. `ended` is whether no turn of it is there anymore, so there is nothing to wait for. If the wait ends with
 * another gateway there, that one does the rest before it runs anything for the agent.
 */
export async function endAll(home, closed, ended = false, isOther = () => false) {
  endMark(home);
  if (!ended) await Bun.sleep(ENDING_MS);
  if (isOther()) return;
  await killAll(home, closed);
  rmSync(endingOf(home), { force: true });
}

/** Ends what a gateway that closed left, in the folder of all the agents. */
export const endLeft = (all, closed, isOther) => Promise.all(marked(all).map((home) => endAll(home, closed, false, isOther)));

export const keeperOf = (all) => join(all, KEEPER);
/** Whether another gateway opened after that one. */
export const isReplaced = (all, id) => !existsSync(keeperOf(all)) || readFileSync(keeperOf(all), "utf8") !== id;
