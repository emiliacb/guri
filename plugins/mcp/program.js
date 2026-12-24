/**
 * An MCP server that is a program of this computer, as the SDK takes what connects it: messages in lines, over stdin and stdout. The one of
 * the SDK leaves behind the children of the program, like the ones of npx: here it has a group of its own, which ends whole.
 */
import { homedir } from "node:os";
import { Fatal } from "guri";
import { ReadBuffer, serializeMessage } from "./sdk.js";

const MAX_BYTES = 10 * 1024 * 1024; // of one message
const TRACE = 10_000; // characters of what it said in stderr. The first ones can be half of a key: only the end is ever shown
const GRACE_MS = 2_000;
const LAST_WORDS_MS = 200; // for what a program wrote before it ended
/** The rest of the environment can have the keys of guri. */
const GIVEN = ["HOME", "LANG", "LOGNAME", "PATH", "SHELL", "TERM", "TMPDIR", "USER"];

const running = new Set();
const kill = ({ pid }, signal) => { try { process.kill(-pid, signal); } catch {} }; // the minus sign is for its children too, and all can have ended
process.once("exit", () => { for (const program of running) kill(program, "SIGKILL"); });

export class Program {
  /** The SDK knows by `pid` and `stderr` that this is a program, and then one that does not answer its first question is an old one, not a broken one. */
  pid = null;
  stderr = null;
  /** what it said in stderr, only the end */
  trace = "";
  /** @type {string | undefined} why it was closed from here */
  problem;

  /** @param {{ command: string[], env?: Record<string, string> }} what */
  constructor({ command, env }) {
    this.command = command;
    this.env = { ...Object.fromEntries(GIVEN.flatMap((name) => process.env[name] === undefined ? [] : [[name, process.env[name]]])), ...env };
  }

  async start() {
    const [name] = this.command;
    if (!Bun.which(name, { PATH: this.env.PATH })) throw new Fatal(`${name} is not installed where the gateway runs`);
    this.proc = Bun.spawn(this.command, { cwd: homedir(), env: this.env, stdin: "pipe", stdout: "pipe", stderr: "pipe", detached: true });
    this.pid = this.proc.pid;
    running.add(this);
    const read = Promise.all([this.listen(), this.follow()]);
    this.ended = this.proc.exited.then(async () => {
      await Promise.race([read, Bun.sleep(LAST_WORDS_MS)]);
      kill(this, "SIGKILL"); // the children that it left
      running.delete(this);
      this.onclose?.();
    });
  }

  async listen() {
    const buffer = new ReadBuffer({ maxBufferSize: MAX_BYTES });
    for await (const chunk of this.proc.stdout) {
      try { buffer.append(chunk); } catch {
        this.problem = `it sent more than ${MAX_BYTES / 1024 / 1024} MB at once`;
        kill(this, "SIGKILL");
        return;
      }
      for (;;) {
        try {
          const message = buffer.readMessage();
          if (!message) break;
          this.onmessage?.(message);
        } catch (error) { this.onerror?.(error); } // a line that is not a message
      }
    }
  }

  async follow() {
    for await (const chunk of this.proc.stderr.pipeThrough(new TextDecoderStream())) this.trace = (this.trace + chunk).slice(-TRACE);
  }

  async send(message) {
    if (this.proc.exitCode !== null) throw new Error("the program ended");
    this.proc.stdin.write(serializeMessage(message));
    await this.proc.stdin.flush();
  }

  /** It ends on its own when nobody writes to it anymore, and by force if it does not. */
  async close() {
    if (!this.proc) return this.onclose?.();
    try { await this.proc.stdin.end(); } catch {}
    for (const signal of ["SIGTERM", "SIGKILL"]) {
      if (await Promise.race([this.ended.then(() => true), Bun.sleep(GRACE_MS)])) return;
      kill(this, signal);
    }
    await this.ended;
  }
}
