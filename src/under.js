/**
 * Runs a command under nono in a machine where nono ran before: what a plugin asks to run there is not written by guri, and anything that runs
 * outside of nono can read the keys of the turn that is there. underOf() in outside.js sends it, with nono.js and nono.json.
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { protect } from "./nono.js";

const [folder, ...command] = process.argv.slice(2);
const end = (message, code) => {
  console.error(message);
  process.exit(code);
};
delete process.env.NODE_OPTIONS; // it did its work when this began, and the node of an agent can be too old for it
const guard = await protect(JSON.parse(readFileSync(join(folder, "nono.json"), "utf8")), folder, true).catch(({ message }) => end(message, 1));
const { command: [name, ...args], env } = guard.wrap(command, { ...process.env, PATH: process.env.GURI_PATH });
delete env.GURI_PATH;
spawn(name, args, { env, stdio: "inherit" }).on("error", ({ message }) => end(message, 127)).on("close", (code) => process.exit(code ?? 137));
