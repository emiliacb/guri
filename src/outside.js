/** The side of the gateway of a turn that runs in a machine with inside.js. Its host only has to run a program, with `host/<name>/turn`, and write a file, with `host/<name>/run`. */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const FILES = ["follow.js", "inside.js", "loop.js"];
const sh = (script) => ["/bin/sh", "-c", script];

/**
 * Runs a turn there, or goes on with the one that runs there since before the gateway closed. When it closes now the program is left alone.
 * @param {import("./guri.js").Guri} guri
 * @param {string} path the one of the host that runs it
 * @param {number} id of the message that asked for the turn
 * @param {(done: any, known: boolean) => Promise<any>} answer what the loop asks for, as loop.js says. `known` is whether it asks for something that can have begun
 * @param {any} who
 */
export async function turnInside(guri, path, id, answer, who) {
  const folder = `/tmp/guri-${Bun.hash(guri.dir).toString(36)}-${id}`;
  const over = new AbortController();
  const inside = { ...who, signal: AbortSignal.any([who.signal, over.signal]) };
  const answers = new Map(); // by the number of what was asked
  const failed = Promise.withResolvers();
  let began = false;

  async function heard(line) {
    if (guri.stopped) return;
    const { n, done, began: now } = JSON.parse(line);
    if (now) return void (began = true);
    if (answers.has(n) && Bun.peek.status(answers.get(n)) === "pending") return; // it asks again while it waits
    if (!answers.has(n)) answers.set(n, answer(done, !(began && n === 1)));
    const next = await answers.get(n);
    // It is there whole or not at all. If the host fails, the program asks again.
    await guri.call("program/run", { command: sh(`cat > ${folder}/turn/${n}.new && mv ${folder}/turn/${n}.new ${folder}/turn/${n}`), input: JSON.stringify({ next }), seconds: 30 }, inside).catch(() => {});
  }

  const files = FILES.map((name) => `echo ${Buffer.from(readFileSync(join(guri.plugins.root, "src", name))).toString("base64")} | base64 -d > ${folder}/${name}`);
  const command = sh([`mkdir -p ${folder}`, ...files, `exec node ${folder}/${FILES[0]}`].join(" && "));
  const closing = guri.stopping.promise.then(async () => {
    await Promise.allSettled(answers.values()); // a step that is on its way is saved
    throw new Error("the gateway is closing");
  });
  try {
    const { code, errors } = await Promise.race([guri.call(path, { command, heard: (line) => void heard(line).catch(failed.reject) }, inside), failed.promise, closing]);
    if (code !== 0) throw new Error(`the program of the turn ended with ${code}: ${errors.trim()}`);
  } finally { if (!guri.stopped || who.signal.aborted) over.abort(); }
}
