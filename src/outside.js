/** The side of the gateway of a turn that runs in a machine with in-machine.js. Its host only has to run a program, with `host/<name>/turn`, and write a file, with `host/<name>/run`. */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const listening = new Map(); // by the id of each turn, what takes the lines that its program writes

/** The host of a turn runs in the program of a plugin, so it cannot get a function: it sends each line here. */
export const heardPath = { by: "plugin", params: ["listener", "line"], help: "give guri a line that the program of a turn wrote in its machine", run: ({ listener, line }) => listening.get(listener)?.(line) };

/** The files of src that go into the machine, which build.js puts in the binaries. */
export const SENT = ["in-machine.js", "loop.js"];

/**
 * @param {import("./guri.js").Guri} guri
 * @param {string} path the one of the host that runs it
 * @param {(signal: AbortSignal) => (what: string, input: any) => Promise<any>} open gives what answers to the loop, as loop.js says, until the signal
 * @param {any} who
 */
export async function turnInside(guri, path, open, who) {
  const folder = `/tmp/guri-${crypto.randomUUID()}`;
  const over = new AbortController();
  const inside = { ...who, signal: AbortSignal.any([who.signal, over.signal]) };
  const answers = new Map(); // by the number of what was asked
  const answer = open(inside.signal);
  let last = Promise.resolve();
  const failed = Promise.withResolvers();
  const sh = (script) => ["/bin/sh", "-c", script];

  async function heard(line) {
    const { n, what, input } = JSON.parse(line);
    if (answers.has(n) && Bun.peek.status(answers.get(n)) === "pending") return; // it asks again while it waits
    if (!answers.has(n)) answers.set(n, last = last.then(() => answer(what, input))); // one at a time, whatever the program sends
    const value = await answers.get(n);
    // It is there whole or not at all. If the host fails, the program asks again.
    await guri.call("program/run", { command: sh(`cat > ${folder}/${n}.new && mv ${folder}/${n}.new ${folder}/${n}`), input: JSON.stringify({ value }), seconds: 30 }, inside).catch(() => {});
  }

  const files = SENT.map((name) => `echo ${Buffer.from(readFileSync(join(guri.plugins.root, "src", name))).toString("base64")} | base64 -d > ${folder}/${name}`);
  const command = sh([`mkdir ${folder}`, ...files, `exec node ${folder}/${SENT[0]}`].join(" && "));
  const listener = crypto.randomUUID();
  listening.set(listener, (line) => void heard(line).catch(failed.reject));
  try {
    const { code, errors } = await Promise.race([guri.call(path, { command, listener }, inside), failed.promise]);
    if (code !== 0) throw new Error(`the program of the turn ended with ${code}: ${errors.trim()}`);
  } finally {
    listening.delete(listener);
    over.abort();
    await Promise.allSettled(answers.values()); // so nothing of this one runs next to the one that comes after it
  }
}
