import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Fatal } from "../src/guri.js";

const KILL_MS = 20;
const KILLS = 20; // of a program that is stopped, at most

/**
 * Runs a program on this computer, with nothing around it: only for the tests.
 * @param {import("../src/gateway.js").Program} program
 * @param {{ folder: string, secrets: string[], signal?: AbortSignal }} where it starts, the environment variables that it must not get, and what stops it before its time
 * @returns {Promise<import("../src/gateway.js").Ran>}
 */
export async function runProgram({ command, env, input, seconds, maxChars = Infinity, home }, { folder, secrets, signal }) {
  if (!Bun.which(command[0], { PATH: process.env.PATH })) throw new Fatal(`${command[0]} is not installed where the gateway runs`);
  const { USER, TMPDIR, LANG, PATH } = process.env;
  const empty = home && mkdtempSync(join(tmpdir(), "guri-home-"));
  const given = home ? { USER, TMPDIR, LANG, PATH, ...Object.fromEntries(home.map((name) => [name, empty])) } : Object.fromEntries(Object.entries(process.env).filter(([name]) => !secrets.includes(name)));

  mkdirSync(folder, { recursive: true });
  const proc = Bun.spawn(command, { cwd: empty ?? folder, env: { ...given, ...env }, stdin: input === undefined ? "ignore" : new Blob([input]), stdout: "pipe", stderr: "pipe", detached: true });
  let isEmpty = false; // then the number of the group can be of another one
  const killAll = (times) => {
    if (isEmpty) return;
    try { process.kill(-proc.pid, "SIGKILL"); } catch { isEmpty = true; } // the minus sign includes its children
    if (!isEmpty && times > 1) setTimeout(killAll, KILL_MS, times - 1); // in macOS a child that was starting can be left alive
  };
  const kill = () => {
    killAll(KILLS);
    if (empty) rmSync(empty, { recursive: true, force: true });
  };
  const ran = { output: "", errors: "" };
  const keep = (name) => (chunk) => { ran[name] = (ran[name] + chunk).slice(-maxChars); };
  const read = async (stream, add) => { for await (const chunk of stream.pipeThrough(new TextDecoderStream())) add(chunk); };

  process.once("exit", kill);
  signal?.addEventListener("abort", kill);
  if (signal?.aborted) kill();
  try {
    const all = Promise.all([proc.exited, read(proc.stdout, keep("output")), read(proc.stderr, keep("errors"))]);
    const ended = await (seconds ? Promise.race([all, Bun.sleep(seconds * 1_000)]) : all);
    if (!ended) kill();
    return { ...ran, ...(ended ? { code: ended[0] } : { stopped: seconds }) };
  } finally {
    process.off("exit", kill);
    signal?.removeEventListener("abort", kill);
    if (empty) rmSync(empty, { recursive: true, force: true });
  }
}
