/**
 * One thing that the gateway asks, in lines of JSON: what to do, and later maybe `{"stop":true}`. A program answers with what it writes, in `out` and
 * `err`, and how it ended, in `code`. When the connection is cut a command ends, and a turn goes on: the gateway that comes next finds it.
 */
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

const ID = /^[0-9a-f]{12,24}$/;
const ENDING_MS = 5_000; // for a turn to end by itself what it runs

/**
 * @param {import("node:stream").Readable} input
 * @param {import("node:stream").Writable} output
 * @param {{ enter: (id: string) => Promise<string[]>, end: (id: string) => Promise<any>, off: () => Promise<any>, clock: (now: number) => Promise<any> }} place `enter` opens the one of an agent and gives the words before what runs in it
 */
export async function serve(input, output, { enter, end, off, clock }) {
  const say = (line) => output.write(`${JSON.stringify(line)}\n`);
  const lines = createInterface({ input });
  const first = Promise.withResolvers();
  let [asked, program, stopped] = [false, undefined, false];
  const kill = (signal) => { try { process.kill(-program.pid, signal); } catch {} };
  const stop = () => {
    stopped = true;
    if (!program) return;
    kill("SIGTERM");
    setTimeout(kill, ENDING_MS, "SIGKILL").unref();
  };
  lines.on("line", (line) => {
    if (asked) return void (JSON.parse(line).stop && stop());
    asked = true;
    first.resolve(JSON.parse(line));
  }).on("close", () => first.resolve({}));
  output.on("error", () => {});

  const { id, what, now, command, env = {}, input: text, seconds } = await first.promise;
  if (what === "hello") return say({ hello: await clock(now).then(() => true) });
  if (what === "off") return void await off();
  if (!ID.test(id)) return say({ error: "that is not an agent" });
  if (what === "end") return say(await end(id).then(() => ({ code: 0 }), ({ message }) => ({ error: message })));

  let [name, ...args] = [];
  try { [name, ...args] = [...await enter(id), ...command]; } catch ({ message }) { return say({ error: message }); }
  if (stopped) return say({ code: 143 });
  await new Promise((done) => {
    let late;
    const over = (line) => {
      clearTimeout(late);
      say(line);
      done();
    };
    program = spawn(name, args, { env, stdio: ["pipe", "pipe", "pipe"], detached: true });
    program.stdin.on("error", () => {}).end(text);
    for (const [from, to] of [["stdout", "out"], ["stderr", "err"]]) program[from].setEncoding("utf8").on("data", (data) => {
      if (say({ [to]: data })) return;
      program[from].pause();
      output.once("drain", () => program[from].resume());
    });
    program.on("error", ({ message }) => over({ error: message })).on("close", (code) => over({ code: code ?? 137 }));
    lines.on("close", () => kill(what === "turn" ? "SIGHUP" : "SIGKILL"));
    if (seconds) late = setTimeout(() => {
      kill("SIGKILL");
      over({ stopped: seconds });
    }, seconds * 1_000);
  });
}
