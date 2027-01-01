/** The side of the gateway of a turn that runs in a machine with in-machine.js. Its host only has to run a program, with `host/<name>/turn`, and write a file, with `host/<name>/run`, and both go through program/. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isOff, readJson } from "./config.js";
import { Fatal } from "./db.js";
import { RELEASE } from "./nono.js";
import { NOT_HIDDEN } from "./machines.js";
import { CLEAN, quote } from "./shell.js";

const listening = new Map(); // by the id of each turn, what takes the lines that its program writes

/** The host of a turn runs in the program of a plugin, so it cannot get a function: it sends each line here. */
export const heardPath = { by: "plugin", params: ["listener", "line"], help: "give guri a line that the program of a turn wrote in its machine", run: ({ listener, line }) => listening.get(listener)?.(line) };

/** The files of src that go into the machine, which build.js puts in the binaries. */
export const SENT = ["follow.js", "in-machine.js", "loop.js", "nono.js", "under.js"];
const OLD_NODE = "the node of this machine is too old to keep the key of a model from a debugger: it has to be 22.14 or later, or 23.7 or later in 23";
const sh = (script) => ["/bin/sh", "-c", script];
/** The commands that put files of guri in a folder of a machine: the names of src, and the release of nono. */
const filesIn = (guri, folder, names) => [
  ...names.map((name) => `echo ${Buffer.from(readFileSync(join(guri.plugins.root, "src", name))).toString("base64")} | base64 -d > ${folder}/${name}`),
  `echo ${Buffer.from(JSON.stringify(RELEASE)).toString("base64")} | base64 -d > ${folder}/nono.json`,
];

/**
 * The words that go before a command so it runs under nono, in a machine where nothing runs without it.
 * @param {{ plugins: import("./plugins.js").Plugins }} guri
 */
export const underOf = (guri) => ["/bin/sh", "-c", `${CLEAN}; d=$(mktemp -d /var/tmp/guri-run-XXXXXX) || exit 1; trap 'rm -rf "$d"' EXIT; ${filesIn(guri, '"$d"', ["under.js", "nono.js"]).join(" && ")} && node "$d/under.js" "$d" "$@"`, "sh"];

export const nonoPath = ({ plugins }) => ({ by: "plugin", help: "the code of src/nono.js, for a machine that a plugin makes", run: () => ({ code: readFileSync(join(plugins.root, "src", "nono.js"), "utf8") }) });

/**
 * What the agents that are programs need in a machine for Linux with the processor of this computer, as `program` of their paths says: the `name` that it gets, the `path` of its file in
 * the .tgz of `url`, with its `sha256`, and the `size` and the `sha512` of all of it. In `program` all but the first two are by processor, in `arm64` and `x64`.
 * @param {{ plugins: import("./plugins.js").Plugins, config?: Record<string, any> }} guri
 * @returns {{ name: string, path: string, sha256: string, url: string, size: number, sha512: string }[]}
 */
export const programsOf = ({ plugins, config = {} }) => plugins.names().filter((name) => !isOff(name, config)).flatMap((name) => Object.values(readJson(join(plugins.folderOf(name), "plugin.json"))).flatMap(({ program }) => program?.[process.arch] ? { name: program.name, path: program.path, ...program[process.arch] } : []));

/**
 * Runs a turn there, or goes on with the one that runs there since before the gateway closed. When it closes now the program is left alone.
 * @param {import("./guri.js").Guri} guri
 * @param {number} id of the message that asked for the turn
 * @param {(signal: AbortSignal) => (done: any, known: boolean) => Promise<any>} open gives what answers to the loop, as loop.js says, until the signal. `known` is whether it asks for something that can have begun
 * @param {any} who
 */
export async function turnInside(guri, id, open, who) {
  const folder = `/var/tmp/guri-${Bun.hash(guri.dir).toString(36)}-${id}`;
  const over = new AbortController();
  const inside = { ...who, signal: AbortSignal.any([who.signal, over.signal]) };
  const answers = new Map(); // by the number of what was asked
  const answer = open(inside.signal);
  let last = Promise.resolve();
  const failed = Promise.withResolvers();
  let [began, ended, listened] = [false, false, false];
  let noted; // what the host is keeping of the machine
  let problem; // why the program says that the turn cannot be done: a Fatal if to try again cannot help

  async function heard(line) {
    if (guri.stopped) return;
    const { n, done, ...news } = JSON.parse(line);
    if (news.began) began = true;
    if (news.over) ended = true;
    if (news.fatal) problem = new Fatal(news.fatal);
    if (news.failed) problem = new Error(news.failed);
    // It is said in the state of the machine, if its host has where.
    // Each ask says that nono ran, so it is kept also if the gateway was closed when it began.
    if (news.note !== undefined || (news.ran && !noted)) noted = guri.call("program/note", { text: news.note === undefined ? "" : NOT_HIDDEN + news.note, ran: news.ran }, inside).catch((error) => { if (news.ran) throw error; }); // the host has to keep that it ran
    await noted;
    if (!n) return;
    if (answers.has(n) && Bun.peek.status(answers.get(n)) === "pending") return; // it asks again while it waits
    // A request to the API does not wait for the step that is being asked. One that comes again to a gateway that opened in the middle may have been done.
    if (!answers.has(n) && done?.api) answers.set(n, answer(done.again || (!began && !listened) ? { ...done, again: true } : done, true));
    else if (!answers.has(n)) answers.set(n, last = last.then(() => answer(done, !(began && n === 1)))); // one at a time, whatever the program sends
    listened = true;
    const next = await answers.get(n);
    // It is there whole or not at all. If the host fails, the program asks again.
    const written = await guri.call("program/run", { command: sh(`umask 077; cat > ${folder}/turn/${n}.new && mv ${folder}/turn/${n}.new ${folder}/turn/${n}`), input: JSON.stringify({ next }), seconds: 30, own: true }, inside).catch((error) => { if (error instanceof Fatal) throw error; });
    // An answer of the API can be big, and a program can ask for many. Who asks again for one says that it does.
    if (done?.api && written?.code === 0) answers.delete(n);
  }

  const files = filesIn(guri, folder, SENT);
  // An older node does not start with the NODE_OPTIONS of CLEAN.
  files.push(`{ node -e 0 || { echo ${quote(JSON.stringify({ fatal: OLD_NODE }))}; exit 1; }; }`);
  const command = sh(`${CLEAN}; ${[`mkdir -p ${folder}`, `chmod 700 ${folder}`, ...files, `exec node ${folder}/${SENT[0]}`].join(" && ")}`);
  const closing = guri.stopping.promise.then(async () => {
    await Promise.allSettled(answers.values()); // a step that is on its way is saved
    throw new Error("the gateway is closing");
  });
  const listener = crypto.randomUUID();
  listening.set(listener, (line) => void heard(line).catch(failed.reject));
  try {
    const { code, errors } = await Promise.race([guri.call("program/turn", { command, listener }, inside), failed.promise, closing]);
    await noted; // the next turn has to find it kept
    if (problem) throw problem;
    if (!ended) throw new Error(`the program of the turn ended with ${code}: ${errors.trim()}`);
  } finally {
    listening.delete(listener);
    if (!guri.stopped || who.signal.aborted) over.abort();
    await Promise.allSettled(answers.values()); // so nothing of this one runs next to the one that comes after it
  }
}
