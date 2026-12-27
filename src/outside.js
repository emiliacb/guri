/** The side of the gateway of a turn that runs in a machine with inside.js. Its host only has to run a program, with `host/<name>/turn`, and write a file, with `host/<name>/run`. */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const FILES = ["inside.js", "loop.js"];

/**
 * @param {import("./guri.js").Guri} guri
 * @param {string} path the one of the host that runs it
 * @param {(what: string, input: any) => Promise<any>} answer what the loop asks for, as loop.js says
 * @param {any} who
 */
export async function turnInside(guri, path, answer, who) {
  const folder = `/tmp/guri-${crypto.randomUUID()}`;
  const over = new AbortController();
  const inside = { ...who, signal: AbortSignal.any([who.signal, over.signal]) };
  const answers = new Map(); // by the number of what was asked
  const failed = Promise.withResolvers();
  const sh = (script) => ["/bin/sh", "-c", script];

  async function heard(line) {
    const { n, what, input } = JSON.parse(line);
    if (answers.has(n) && Bun.peek.status(answers.get(n)) === "pending") return; // it asks again while it waits
    if (!answers.has(n)) answers.set(n, answer(what, input));
    const value = await answers.get(n);
    // It is there whole or not at all. If the host fails, the program asks again.
    await guri.call("program/run", { command: sh(`cat > ${folder}/${n}.new && mv ${folder}/${n}.new ${folder}/${n}`), input: JSON.stringify({ value }), seconds: 30 }, inside).catch(() => {});
  }

  const files = FILES.map((name) => `echo ${Buffer.from(readFileSync(join(guri.plugins.root, "src", name))).toString("base64")} | base64 -d > ${folder}/${name}`);
  const command = sh([`mkdir ${folder}`, ...files, `exec node ${folder}/${FILES[0]}`].join(" && "));
  try {
    const { code, errors } = await Promise.race([guri.call(path, { command, heard: (line) => void heard(line).catch(failed.reject) }, inside), failed.promise]);
    if (code !== 0) throw new Error(`the program of the turn ended with ${code}: ${errors.trim()}`);
  } finally { over.abort(); }
}
