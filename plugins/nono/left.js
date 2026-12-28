/**
 * Ends what an agent left running. A process that opens a session of its own is in no group nor family that says whose it is, but it can never
 * leave its sandbox: it is one that can write in the folder of the agent and cannot read the one of the gateway.
 */
import { FFIType, dlopen, ptr } from "bun:ffi";

const PATH_NO_REPORT = 1 | 0x40000000;
const ROUNDS = 100; // one that makes others all the time needs many
const LOOK_MS = 20;
let check;

/** sandbox_check() takes the path as a variable argument, which Apple's arm64 passes in the stack, after the 8 registers. */
function open() {
  const { i32, ptr: pointer, u64 } = FFIType;
  const pad = process.arch === "arm64" ? [0, 0, 0, 0, 0] : [];
  const { symbols } = dlopen("/usr/lib/libSystem.B.dylib", { sandbox_check: { args: [i32, pointer, i32, ...pad.map(() => u64), pointer], returns: i32 } });
  const text = (value) => Buffer.from(`${value}\0`);
  return (pid, operation, path) => {
    const [name, where] = [text(operation), text(path)];
    return symbols.sandbox_check(pid, ptr(name), PATH_NO_REPORT, ...pad, ptr(where));
  };
}

function leftIn(folder, closed) {
  check ??= open();
  const { stdout } = Bun.spawnSync(["/bin/ps", "-U", String(process.getuid()), "-o", "pid="]);
  return stdout.toString().trim().split("\n").map(Number).filter((pid) => pid !== process.pid && check(pid, "file-write-data", folder) === 0 && check(pid, "file-read-data", closed) === 1);
}

/** @param {string} closed the folder of the gateway, which only a sandbox cannot read */
export async function killAll(folder, closed) {
  for (let i = 0; i < ROUNDS; i++) {
    const left = leftIn(folder, closed);
    if (!left.length) return;
    for (const pid of left) try { process.kill(pid, "SIGKILL"); } catch {}
    await Bun.sleep(LOOK_MS);
  }
  throw new Error("something that an agent left running did not end");
}
