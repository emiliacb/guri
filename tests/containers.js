/**
 * A program of containers that is not one: each container is a folder, and its commands really run there. As in the real ones, a command goes on
 * when the one that waits for it is killed, and it only gets the variables that `-e` names.
 */
import { appendFileSync, chmodSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TIMEOUT } from "./boat.js";
import { newFolder } from "./folders.js";
import { createData, createGuri } from "./setup.js";

async function main([root, verb, ...args]) {
  const fail = (text) => {
    console.error(`Error response from daemon: ${text}`);
    process.exit(1);
  };
  appendFileSync(join(root, "calls"), `${JSON.stringify([verb, ...args])}\n`);
  if (existsSync(join(root, "fail"))) fail(readFileSync(join(root, "fail"), "utf8"));
  const box = (name) => join(root, "boxes", name);
  const isOn = (name) => existsSync(join(box(name), "on"));
  const turnOn = (name) => writeFileSync(join(box(name), "on"), "");

  if (verb === "start") return existsSync(box(args[0])) ? turnOn(args[0]) : fail(`No such container: ${args[0]}`);
  if (verb === "run") {
    const name = args[args.indexOf("--name") + 1];
    if (existsSync(box(name))) fail(`the name ${name} is in use`);
    for (const folder of ["home", "tmp"]) mkdirSync(join(box(name), folder), { recursive: true });
    return turnOn(name);
  }
  if (verb === "stop") {
    const [name] = args;
    for (const pid of readdirSync(box(name)).filter((file) => /^\d+$/.test(file))) try { process.kill(-pid, "SIGKILL"); } catch {}
    rmSync(join(box(name), "tmp"), { recursive: true });
    mkdirSync(join(box(name), "tmp"));
    return rmSync(join(box(name), "on"), { force: true });
  }

  const env = {};
  let hasInput = false;
  while (args[0].startsWith("-")) {
    if (args.shift() === "-i") hasInput = true;
    else env[args[0]] = process.env[args.shift()];
  }
  const [name, ...command] = args;
  if (!isOn(name)) fail(`container ${name} is not running`);
  const [home, tmp] = ["home", "tmp"].map((folder) => join(box(name), folder));
  const files = ["out", "errors"].map((file) => join(root, `${file}-${process.pid}`));
  const proc = Bun.spawn(command.map((word) => word.replace(/\/tmp\/guri-(?!test)/g, `${tmp}/guri-`)), { cwd: home, env: { HOME: home, TMPDIR: tmp, PATH: `${join(root, "bin")}:/usr/bin:/bin`, ...env }, stdin: hasInput ? new Blob([await Bun.stdin.text()]) : "ignore", stdout: openSync(files[0], "a"), stderr: openSync(files[1], "a"), detached: true });
  writeFileSync(join(box(name), String(proc.pid)), "");
  const chunk = Buffer.alloc(65_536);
  const all = files.map((file, i) => ({ from: openSync(file, "r"), to: [process.stdout, process.stderr][i], seen: 0 }));
  for (let ended = false; !ended; await Bun.sleep(10)) {
    ended = proc.exitCode !== null || proc.signalCode !== null;
    for (const one of all) for (let size; (size = readSync(one.from, chunk, 0, chunk.length, one.seen)); one.seen += size) one.to.write(Buffer.from(chunk.subarray(0, size)));
  }
  process.exitCode = proc.exitCode ?? 137;
}
if (import.meta.main) await main(process.argv.slice(2));

export function openContainers() {
  const root = newFolder();
  for (const folder of ["bin", "boxes"]) mkdirSync(join(root, folder));
  const add = (name, code) => {
    writeFileSync(join(root, "bin", name), code);
    chmodSync(join(root, "bin", name), 0o755);
  };
  add("timeout", TIMEOUT);
  add("node", `#!/bin/bash\nexec "${process.execPath}" "$@"`);
  add("containers", `#!/bin/bash\nexec "${process.execPath}" "${import.meta.path}" "${root}" "$@"`);
  return {
    root,
    program: join(root, "bin", "containers"),
    calls: (verb) => readFileSync(join(root, "calls"), "utf8").trim().split("\n").map((line) => JSON.parse(line)).filter(([first]) => !verb || first === verb),
    boxes: () => readdirSync(join(root, "boxes")),
    isOn: (name) => existsSync(join(root, "boxes", name, "on")),
    fail: (text) => writeFileSync(join(root, "fail"), text),
  };
}

/** A guri with the plugin on, and a second bot, helper. */
export function turnOn({ program }, options = {}, dir = createData()) {
  const guri = createGuri(dir);
  if (!guri.agent("helper")) guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  Object.assign(guri.config, { containers: { program, ...options } });
  guri.config.channels["/"].bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  guri.readPaths();
  return guri;
}
