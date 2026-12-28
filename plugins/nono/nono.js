/**
 * The computer of the gateway as a place for the agents: each one has a folder for each channel and person, which is its home, and nono, with the
 * settings of src/nono.js, closes the rest. There is no way here to run a program of an agent without it.
 */
import { mkdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Fatal, WORKSPACE, computerKey, quote, runProgram } from "guri";
import { killAll } from "./left.js";

const MAX_ERRORS = 1_000;
const STOP_MS = 500;
const running = new Map(); // by the folder of an agent, how many of its programs run

/** host/nono/missing */
export function missing() {
  if (process.platform !== "darwin") return "agents run here only in macOS for now";
  if (process.getuid() === 0) return "guri runs as root here: run it as another user";
  if (!Bun.which("node")) return "it needs node: install it";
}

function folderOf(who) {
  const folder = join(who.dir, "agents-here", new Bun.CryptoHasher("sha256").update(computerKey(who)).digest("hex").slice(0, 24));
  mkdirSync(join(folder, "tmp"), { recursive: true, mode: 0o700 });
  return realpathSync(folder);
}

async function runHere(who, command, { env, ...more }) {
  const why = missing();
  if (why) throw new Fatal(why);
  const home = folderOf(who);
  running.set(home, (running.get(home) ?? 0) + 1);
  const { PATH, LANG, USER } = process.env;
  // None of the variables of the gateway go in but these.
  const clean = { env: { PATH, LANG, USER, HOME: home, TMPDIR: join(home, "tmp"), ...env, GURI_NONO: "ran" }, ...more };
  try {
    return await runProgram({ command, ...clean }, { folder: home, secrets: Object.keys(process.env), signal: "signal" in more ? more.signal : who.signal });
  } finally {
    const left = running.get(home) - 1;
    running.set(home, left);
    if (!left) await killAll(home, realpathSync(who.dir));
  }
}

/** host/nono/run. Without `under` it is a program of guri itself, which writes the answers of a turn. */
export function run({ command, env, input, seconds, maxChars, home, under = [] }, who) {
  if (home) throw new Fatal("a program with a key of its own cannot run in this computer yet");
  return runHere(who, ["/bin/bash", "-c", `${WORKSPACE}; exec ${[...under, ...command].map(quote).join(" ")}`], { env, input, seconds, maxChars });
}

/** host/nono/turn */
export async function turn({ command, listener }, who) {
  let sent = Promise.resolve();
  const heard = (line) => { sent = sent.then(() => who.call("agent/heard", { listener, line })).catch(() => {}); }; // the program asks again what gets lost
  // What runs the turn has a session of its own, so it is asked to end. A turn goes on while the gateway is closed.
  const saved = join(who.dir, "agents-here", `${crypto.randomUUID()}.pid`);
  const over = who.signal?.stopped ?? who.signal;
  let ended = false;
  const end = async () => {
    for (; !ended; await Bun.sleep(STOP_MS)) try { process.kill(Number(readFileSync(saved, "utf8")), "SIGTERM"); } catch {} // again, because it can be about to start
  };
  over?.addEventListener("abort", end);
  if (over?.aborted) void end();
  try {
    const ran = await runHere(who, ["/bin/bash", "-c", `echo $$ > ${quote(saved)}; ${WORKSPACE}; exec ${command.map(quote).join(" ")}`], { heard, maxChars: MAX_ERRORS, signal: undefined });
    await sent;
    return ran;
  } finally {
    ended = true;
    over?.removeEventListener("abort", end);
    rmSync(saved, { force: true });
  }
}

/** host/nono/status */
export const status = () => ({ places: [{ here: true, missing: missing() }] });

/** host/nono/place */
export const place = () => ({
  text: "Your commands run in a computer with macOS, in the folder workspace of your home, which is only for you, this channel and the person who asks: leave your files there, and temporary ones in $TMPDIR. You cannot read or write anything else of the computer, nor reach its other programs, and what you leave running ends with your turn. Install what you need in your home.",
  commands: "in this computer, in a folder of its own",
});
