/**
 * Compares the page and the window in every state, in light and in dark: `bun tests/same/run.js [a part of the names]`.
 * It needs a Mac with Chrome, and the window built from the same code. What differs is said, and is also in differs.txt of the folder PICTURES, or of dist/same, with a picture of each one: the page, the window and the difference.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../setup.js";
import "../orphan.js";
import { RUNS, openChrome, openWorld } from "./both.js";
import { states } from "./states.js";

const LANES = 4; // pages and windows that are open at once: more of them take the computer from everybody else
const ALONE = ["busy"]; // where what a person chooses is kept by the gateway

if (!RUNS) throw new Error("build the window first: plugins/desktop/README.md says how");
if (!process.env.PICTURES) rmSync(join(ROOT, "dist", "same"), { recursive: true, force: true });
const PICTURES = process.env.PICTURES ??= join(ROOT, "dist", "same");
mkdirSync(PICTURES, { recursive: true });

const from = performance.now();
const left = states.map((state, i) => ({ ...state, i })).filter(({ name }) => name.includes(process.argv[2] ?? ""));
if (!left.length) throw new Error(`no state has ${process.argv[2]} in its name`);
const count = left.length;
const chrome = await openChrome();
const worlds = new Map();
const busy = new Map(); // how many are in each world
const said = [];
const took = [];

for (const { world } of left) if (!worlds.has(world)) worlds.set(world, openWorld(world));

/** The next state for who is in a world: of the same one, or of the one that has more left for each one that is there. */
function next(world) {
  const free = left.filter((one) => one.world === world || !(ALONE.includes(one.world) && busy.get(one.world)));
  const weight = (name) => free.filter((one) => one.world === name).length / ((busy.get(name) ?? 0) + 1);
  const best = free.some((one) => one.world === world) ? world : [...new Set(free.map((one) => one.world))].sort((a, b) => weight(b) - weight(a))[0];
  const found = free.find((one) => one.world === best);
  if (found) left.splice(left.indexOf(found), 1);
  return found;
}

async function run() {
  const lane = new Worker(new URL("lane.js", import.meta.url).href, { env: { ...process.env, CHROME: chrome.url } });
  const hear = () => new Promise((done, fail) => {
    lane.onmessage = ({ data }) => done(data);
    lane.onerror = ({ message }) => fail(new Error(message));
  });
  const ready = hear();
  const ask = async (what) => {
    await ready;
    lane.postMessage(what);
    return hear();
  };
  let world;
  for (let state; (state = next(world));) {
    if (state.world !== world) {
      busy.set(world, (busy.get(world) ?? 1) - 1);
      world = state.world;
      busy.set(world, (busy.get(world) ?? 0) + 1);
    }
    const { url, token, dir, now } = await worlds.get(world);
    const answer = await ask({ i: state.i, world: { url, token, dir, now } });
    said.push(...answer.said);
    took.push([answer.ms, state.name]);
  }
  busy.set(world, busy.get(world) - 1);
  await ask({});
  lane.terminate();
}

await Promise.all(Array.from({ length: Math.min(LANES, count) }, run));
await Promise.all([chrome.close(), ...[...worlds.values()].map(async (world) => (await world).close())]);
said.sort();
writeFileSync(join(PICTURES, "differs.txt"), said.map((one) => `${one}\n`).join(""));
if (said.length) console.log(said.join("\n"));
if (process.env.TIMES) console.log(took.sort(([a], [b]) => b - a).slice(0, 25).map((one) => one.join(" ")).join("\n"));
console.log(`${count} states in ${((performance.now() - from) / 1_000).toFixed(1)} s, ${said.length ? `with ${said.length} differences: see ${PICTURES}` : "and nothing differs"}`);
process.exit(said.length ? 1 : 0);
