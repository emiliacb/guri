/** What the program of the terminal loads first in a test: after what is typed it says how much of it is done, in a sequence that no terminal shows. */
import "./settled.js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

/** The keychain of a test is a file of its folder, so the next time that the program opens has it, or else it is only in memory. The one of the person is never touched. */
const path = process.env.GURI_TEST_KEYCHAIN;
const kept = new Map(path && existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : []);
const placeOf = ({ service, name }) => `${service} ${name}`;
const save = () => { if (path) writeFileSync(path, JSON.stringify([...kept])); };
const secrets = {
  get: async (place) => kept.get(placeOf(place)) ?? null,
  set: async ({ value, ...place }) => { kept.set(placeOf(place), value); save(); },
  delete: async (place) => { const was = kept.delete(placeOf(place)); save(); return was; },
};
Bun.secrets = secrets;
if (Bun.secrets !== secrets) throw new Error("the program would use the keychain of the person");

const { stdin, stdout } = process;
const { emit } = stdin;
let read = 0;

stdin.emit = function (event, ...given) {
  const heard = emit.call(this, event, ...given);
  if (event === "data") {
    const done = read += Buffer.byteLength(given[0]);
    globalThis.settled().then(() => stdout.write(`\x1b]7777;${done}\x07`));
  }
  return heard;
};
