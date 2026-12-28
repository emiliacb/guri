/**
 * The program that has the containers of this computer: which one it is, and what it needs before the first container, its service on and what it has to
 * download. Nothing is downloaded before the owner says yes, once for each image.
 */
import { existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { Fatal, cut, readJson, runProgram, writeWhole } from "guri";
import { sizeOf } from "./sizes.js";

/** What "plugins.containers" can change in config.json. Without a `program` it is the one that is installed. */
const SETTINGS = { program: "", image: "node:24", idle_seconds: 1_800 };
const PROGRAMS = ["container", "docker", "podman"];
/** How each one turns its service on, and what a person can do if it does not. `yes` is whether it can download a kernel. */
const SERVICES = {
  container: { args: (yes) => ["system", "start", yes ? "--enable-kernel-install" : "--disable-kernel-install"], else: "run `container system start`" },
  docker: { args: () => ["desktop", "start"], else: "open Docker Desktop, or run `sudo systemctl start docker`" },
  podman: { args: () => ["machine", "start"], else: "run `podman machine init` once, and then `podman machine start`" },
};
const NONE = "no program for it is installed: install Docker, Podman or the container of Apple, and it is used on its own";
const ANSWER_MS = 3_000; // that a program has to say that it runs
const GOOD_MS = 60_000; // what is kept of whether it can be used, because guri asks all the time
const BAD_MS = 10_000;
const TURN_ON_SECONDS = 120;
const PULL_SECONDS = 3_600;
export const MAX_ERRORS = 1_000;

export const settingsOf = ({ settings }) => ({ ...SETTINGS, ...settings });

/** What is saved in the folder of the data: the id of this guri, which tells its containers from the ones of another one, since when each one is on or asleep, the `program` that has them, `seen`, the image that was there, and `yes`, the one that the owner let come. */
export function memoryOf(dir) {
  const path = join(dir, "containers.json");
  if (!existsSync(path)) writeWhole(path, JSON.stringify({ guri: crypto.randomUUID(), containers: {} }));
  return readJson(path);
}
export const save = (dir, changes) => writeWhole(join(dir, "containers.json"), JSON.stringify({ ...memoryOf(dir), ...changes }));

/**
 * What goes on in each folder of the data. `going` ends when the program is ready, `doing` is what it does until then, `failed` why it was not, and `kept` what lacks() said.
 * @type {Map<string, { going?: Promise<void>, doing?: string, failed?: string, kept?: { until: number, for: string, said: Promise<string | undefined> }, hear: Set<(doing: string) => void> }>}
 */
const states = new Map();
function stateOf({ dir }) {
  if (!states.has(dir)) states.set(dir, { hear: new Set() });
  return states.get(dir);
}

async function isOn(program) {
  const proc = Bun.spawn([program, ...(basename(program) === "container" ? ["system", "status"] : ["info"])], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
  const timer = setTimeout(() => proc.kill(9), ANSWER_MS);
  const code = await proc.exited;
  clearTimeout(timer);
  return code === 0;
}

/** The one of the settings, and without it the one that has the containers of before, one that is on, or any that is installed. Nothing if there is none. */
export async function programOf(who) {
  const { program } = settingsOf(who);
  if (program) return program;
  const there = PROGRAMS.filter((name) => Bun.which(name));
  const used = there.find((name) => name === memoryOf(who.dir).program);
  if (used || there.length < 2) return used ?? there[0];
  const on = await Promise.all(there.map(isOn));
  return there[Math.max(0, on.indexOf(true))];
}

const run = (who, command, seconds) => runProgram({ command, seconds, maxChars: MAX_ERRORS }, { folder: who.dir, secrets: [] });
const nameOf = (program, image) => `${basename(program)} ${image}`;

/** What the container of Apple has on the disk, which it does not say while its service is off. */
const APPLE = join(process.env.HOME ?? "", "Library", "Application Support", "com.apple.container");
const hasKernel = () => existsSync(join(APPLE, "kernels")) && readdirSync(join(APPLE, "kernels")).some((name) => name.startsWith("default.kernel"));
const hasSaved = (image) => Object.keys(readJson(join(APPLE, "state.json"))).some((name) => name === image || name.endsWith(`/${image}`));

/** What would be downloaded: the `image`, and the `kernel` that the container of Apple needs. */
async function needsOf(who, program) {
  const { image } = settingsOf(who);
  const isApple = basename(program) === "container";
  const has = await isOn(program) ? (await run(who, [program, "image", "inspect", image], ANSWER_MS / 1_000)).code === 0 : memoryOf(who.dir).seen === nameOf(program, image) || (isApple && hasSaved(image));
  return { image: has ? undefined : image, kernel: isApple && !hasKernel() };
}

const mayGet = (who, program) => memoryOf(who.dir).yes === nameOf(program, settingsOf(who).image);

/** The owner lets what is missing come. */
export function allow(who, program) {
  save(who.dir, { yes: nameOf(program, settingsOf(who).image) });
  Object.assign(stateOf(who), { kept: undefined, failed: undefined });
}

async function look(who) {
  const program = await programOf(who);
  if (!program) return NONE;
  if (!Bun.which(program)) return `${program} is not installed: install it, or leave "program" empty to use the one that is`;
  if (mayGet(who, program)) return undefined;
  const { image, kernel } = await needsOf(who, program);
  return image || kernel ? "it has to be downloaded first. The button is in the settings, in Computers" : undefined;
}

/** Why there can be no containers in this computer now, with what to do, or nothing if there can. A service that is off is no reason: ready() turns it on. */
export async function lacks(who) {
  const state = stateOf(who);
  const { program, image } = settingsOf(who);
  const wanted = nameOf(program, image);
  if (!(state.kept?.until > Date.now() && state.kept.for === wanted)) {
    const kept = state.kept = { until: Date.now() + BAD_MS, for: wanted, said: look(who) };
    kept.said.then((why) => { if (!why) kept.until += GOOD_MS - BAD_MS; }, () => {});
  }
  return await state.kept.said ?? state.failed;
}

async function prepare(who, state) {
  const say = (doing) => {
    state.doing = doing;
    for (const hear of state.hear) hear(doing);
  };
  const lacking = await look(who);
  if (lacking) throw new Fatal(lacking);
  const program = await programOf(who);
  const { image } = settingsOf(who);
  const name = basename(program);
  const service = SERVICES[name];
  const yes = mayGet(who, program);
  if (!await isOn(program)) {
    if (!service) throw new Error(`${name} is not running: open it, and try again`);
    say(`turning on ${name}`);
    const { errors, output, stopped } = await run(who, [program, ...service.args(yes)], yes ? PULL_SECONDS : TURN_ON_SECONDS);
    if (!await isOn(program)) throw new Error(`${name} did not turn on: ${cut(stopped ? `it took more than ${stopped} s` : (errors || output).trim(), MAX_ERRORS)}. To do it yourself, ${service.else}`);
  }
  if ((await needsOf(who, program)).image) {
    if (!yes) throw new Fatal("its image has to be downloaded first. The button is in the settings, in Computers");
    say(`getting the image ${image}`);
    const { code, errors, stopped } = await run(who, [program, ...(name === "container" ? ["image", "pull"] : ["pull"]), image], PULL_SECONDS);
    if (code !== 0) throw new Error(`the image ${image} did not come: ${cut(stopped ? `it took more than ${stopped} s` : errors.trim(), MAX_ERRORS)}`);
  }
  save(who.dir, { program, seen: nameOf(program, image) });
}

/** Turns on the service, and gets the image if the owner said yes. Who waits `hear`s what it does. It is done once for all the ones that ask at the same time. */
export async function ready(who, hear = () => {}) {
  const state = stateOf(who);
  state.hear.add(hear);
  if (state.doing) hear(state.doing);
  state.going ??= prepare(who, state).then(() => { state.failed = undefined; }, (error) => {
    state.failed = error.message;
    // It is tried again after a while, or when the owner says.
    setTimeout(() => { if (state.failed === error.message) state.failed = undefined; }, GOOD_MS).unref();
    throw error;
  }).finally(() => { state.going = state.doing = state.kept = undefined; });
  try { await state.going; } finally { state.hear.delete(hear); }
}

/** GET /containers/download, over the computers: what goes on, or what the owner has to say yes to. */
export async function downloads(_, who) {
  const state = stateOf(who);
  if (state.doing) return { options: [{ name: "doing", type: "text", title: `${state.doing[0].toUpperCase()}${state.doing.slice(1)}`, value: "It takes a while only the first time" }] };
  const program = await programOf(who);
  if (!program || !Bun.which(program)) return { options: [{ name: "none", type: "text", title: "No place to run commands here", help: "Install Docker, Podman or the container of Apple. It is used on its own", value: "" }] };
  const change = { path: "POST /containers/download" };
  if (state.failed) return { options: [{ name: "again", type: "action", title: "It could not get ready", help: state.failed, label: "Try again", change }] };
  if (mayGet(who, program)) return { options: [] };
  const { image, kernel } = await needsOf(who, program);
  if (!image && !kernel) return { options: [] };
  const what = [image && `the image ${image}, ${await sizeOf(image)}`, kernel && `a Linux kernel for ${basename(program)}, ${await sizeOf(Bun.which(program), true)}`].filter(Boolean).join(", and ");
  return { options: [{ name: "get", type: "action", title: "Get this computer ready", help: `It downloads ${what}. Only once: then the agents run their commands here, isolated`, label: "Download", change }] };
}

/** POST /containers/download. The yes of the owner. The screens ask how it goes. */
export async function download(_, who) {
  const program = await programOf(who);
  if (!program) throw new Fatal(NONE, 409);
  allow(who, program);
  ready(who).catch((error) => console.error(`containers: ${error.message}`));
  return {};
}
