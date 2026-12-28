/**
 * One thing that the gateway asks, in lines of JSON: what to do, and `{"go":true}` when this says that it is `ready`, so who asked knows whether it can have
 * begun. Later maybe `{"stop":true}`. A program answers with what it writes, in `out` and `err`, and how it ended, in `code`. When the connection is cut a
 * command ends, and a turn goes on: the gateway that comes next finds it.
 */
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

const ID = /^[0-9a-f]{24}$/;
const ENDING_MS = 5_000; // for a turn to end by itself what it runs
const ASKS = /^\{"n":(\d+),/; // how in-machine.js begins what it asks to the gateway

/**
 * @param {import("node:stream").Readable} input
 * @param {import("node:stream").Writable} output
 * @param {{ system?: string, enter: (id: string) => Promise<string[]>, left: (id: string) => void, isAlone: (id: string) => boolean, leave: (id: string) => Promise<any>, off: (now: boolean) => Promise<boolean>, clock: (now: number) => Promise<any> }} place
 * `system` is the name of its disk. `enter` opens the one of an agent and gives the words before what runs in it, and `leave` closes it if nobody else is there. `left` says that the gateway of this one
 * is gone, and `isAlone` whether the ones of all are. `off` returns whether it was turned off
 */
export async function serve(input, output, { system, enter, left, isAlone, leave, off, clock }) {
  const say = (line) => output.write(`${JSON.stringify(line)}\n`);
  const lines = createInterface({ input });
  const [first, go] = [Promise.withResolvers(), Promise.withResolvers()];
  let [asked, program, stopped, gone, onGone, end] = [false, undefined, false, false, () => {}, () => {}];
  const kill = (signal) => { try { process.kill(-program.pid, signal); } catch {} };
  const stop = () => {
    stopped = true;
    go.resolve(false);
    if (!program) return;
    kill("SIGTERM");
    setTimeout(() => {
      kill("SIGKILL");
      end();
    }, ENDING_MS);
  };
  lines.on("line", (line) => {
    const said = JSON.parse(line);
    if (!asked) first.resolve(said);
    else if (said.go) go.resolve(true);
    else if (said.stop) stop();
    asked = true;
  }).on("close", () => {
    gone = true;
    first.resolve({});
    go.resolve(false);
    onGone();
  });
  output.on("error", () => {});

  const { id, what, now, command, env = {}, input: text, seconds, waitSeconds } = await first.promise;
  if (what === "hello") return say({ hello: await clock(now).then(() => true), system });
  if (what === "off") return void (await off(Boolean(now)) || say({ busy: true }));
  if (!ID.test(id)) return say({ error: "that is not an agent" });

  function run([name, ...args]) {
    return new Promise((done) => {
      let [late, rest, last, waits] = [undefined, "", 0, undefined];
      const over = (line) => {
        clearTimeout(late);
        onGone = () => {};
        done(line);
      };
      /** A turn whose gateway does not come back only asks the same again. */
      const look = (data) => {
        const all = (rest + data).split("\n");
        rest = all.pop();
        for (const n of all.map((line) => Number(ASKS.exec(line)?.[1])).filter(Boolean)) {
          if (n > last || !isAlone(id)) waits = undefined;
          else if (Date.now() - (waits ??= Date.now()) >= waitSeconds * 1_000) stop();
          last = Math.max(n, last);
        }
      };
      end = () => over({ code: 137 });
      program = spawn(name, args, { env, stdio: ["pipe", "pipe", "pipe"], detached: true });
      program.stdin.on("error", () => {}).end(text);
      for (const [from, to] of [["stdout", "out"], ["stderr", "err"]]) program[from].setEncoding("utf8").on("data", (data) => {
        if (what === "turn" && to === "out") look(data);
        if (gone || say({ [to]: data })) return;
        program[from].pause();
        output.once("drain", () => program[from].resume());
      });
      program.on("error", ({ message }) => over({ error: message })).on("close", (code) => over({ code: code ?? 137 }));
      onGone = () => {
        if (what !== "turn") {
          kill("SIGKILL");
          return over({ code: 137 }); // what it left can keep its output open
        }
        left(id);
        program.stdout.resume();
        program.stderr.resume();
      };
      if (seconds) late = setTimeout(() => {
        kill("SIGKILL");
        over({ stopped: seconds });
      }, seconds * 1_000);
    });
  }

  let ended;
  try {
    const words = [...await enter(id), ...command];
    say({ ready: true });
    ended = await go.promise && !gone && !stopped ? await run(words) : { code: 143 };
  } catch ({ message }) { ended = { error: message }; }
  await leave(id).catch(({ message }) => { ended = { error: message }; });
  say(ended); // after its place was closed, so what comes next does not find what it left
}
