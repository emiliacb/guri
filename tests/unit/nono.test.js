import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { protect, RELEASE } from "../../src/nono.js";
import { machineLines } from "../../src/machines.js";
import { CLEAN, scriptOf } from "../../src/shell.js";
import { at, openBoat, turnOn, watch } from "../boat.js";
import { openContainers, turnOn as containers } from "../containers.js";
import { newFolder } from "../folders.js";
import { openNono } from "../nono.js";
import { PASSWORD, close, provider, say, until } from "../setup.js";

const { HOME } = process.env;
const included = { ...RELEASE };
let nono;
let boat;
afterEach(() => {
  process.env.HOME = HOME;
  Object.assign(RELEASE, included);
  nono?.close();
  boat?.close();
  nono = boat = undefined;
});

/** With a home where the bun that runs this is not. */
function open(options) {
  nono = openNono(options);
  process.env.HOME = newFolder();
  return nono;
}

test("only the release with its hash runs, and what it wraps has its own home", async () => {
  const { release, downloads, ran } = open();
  const [platform] = Object.keys(release.files);
  const wrong = { ...release, files: { [platform]: [release.files[platform][0], "0".repeat(64)] } };
  const folder = newFolder();
  await expect(protect(wrong, folder)).rejects.toThrow("not the nono that was expected");
  expect([ran(), existsSync(join(folder, "bin"))]).toEqual(["", false]);

  const guard = await protect(release, folder);
  const { command: [name, ...args], env } = guard.wrap(["/bin/sh", "-c", 'echo "$GURI_WRAPPED $HOME $KEPT"'], { ...process.env, KEPT: "yes" });
  expect(spawnSync(name, args, { env, encoding: "utf8" }).stdout.trim()).toBe(`1 ${process.env.HOME} yes`);
  await protect(release, newFolder());
  expect(downloads).toHaveLength(2); // the wrong one, and once the good one
  expect(ran()).not.toContain("updates=asked");
});

test("the proxy gets the key in its environment, and gives a substitute", async () => {
  const { release, ran } = open();
  const guard = await protect(release, newFolder());
  const { url, substitute } = await guard.proxy({ upstream: "https://api.example.com", header: "Authorization", format: "Bearer {}", paths: ["/v1/messages"] }, "real-key");
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/model$/);
  const line = ran().split("\n").find((one) => one.startsWith("proxy"));
  expect(line).toContain(`updates=1 key=real-key pass=${substitute}`);
  expect(line.split(" key=")[0]).not.toContain("real-key");
  guard.close();
  await until(() => !nono.proxying());
});

test("a program that starts with a key does not listen for a debugger when a command signals it", async () => {
  const program = Bun.spawn(["/bin/bash", "-c", `${CLEAN}; exec node -e 'console.log(1); setInterval(() => {}, 1000)'`], { env: process.env, stdout: "pipe", stderr: "pipe" });
  await program.stdout.getReader().read();
  program.kill("SIGUSR1");
  await Bun.sleep(500);
  program.kill("SIGKILL");
  expect(await new Response(program.stderr).text()).not.toContain("Debugger listening");
});

test("where nono does not start, it says why", async () => {
  const { release } = open({ broken: true });
  await expect(protect(release, newFolder())).rejects.toThrow("nono does not start: no Landlock here");
});

test("where it ran before and does not now, it says that it is broken", async () => {
  const { release, break: breaks } = open();
  await protect(release, newFolder());
  breaks();
  await expect(protect(release, newFolder())).rejects.not.toMatchObject({ broken: true });
  await expect(protect(release, newFolder(), true)).rejects.toMatchObject({ broken: true, message: expect.stringContaining("no Landlock here") });
});

test("a download that fails where nono ran before can pass, and nothing runs meanwhile", async () => {
  const { release } = open();
  const down = { ...release, dir: newFolder(), url: "http://127.0.0.1:1/" };
  await expect(protect(down, newFolder(), true)).rejects.toMatchObject({ broken: true, passing: true });
  nono.break();
  await expect(protect(release, newFolder(), true)).rejects.toMatchObject({ broken: true, passing: undefined });
});

test("a turn whose download of nono fails where it ran before is tried again, and then goes on", async () => {
  nono = openNono();
  boat = openBoat();
  Object.assign(RELEASE, nono.release);
  const guri = turnOn(boat);
  provider.answers = [[["bash", { command: "true" }]], "done"];
  await say(guri, "@guri hello");
  Object.assign(RELEASE, { dir: newFolder(), url: "http://127.0.0.1:1/" });
  const notices = [];
  guri.onNotice = (_, text) => notices.push(text);
  provider.answers = ["done again"];
  const again = say(guri, "@guri again");
  await until(() => notices.some((text) => text.includes("could not be downloaded")), "it is said", 20_000);
  expect(provider.answers).toHaveLength(1); // nothing was asked of the model meanwhile
  Object.assign(RELEASE, nono.release);
  expect(await again).toBe("done again");
  close(guri);
}, 40_000);

test("the gateway keeps that nono ran in a machine, also when it loses its files and guri is opened again", async () => {
  nono = openNono();
  boat = openBoat();
  Object.assign(RELEASE, nono.release);
  const guri = turnOn(boat);
  provider.answers = [[["bash", { command: "true" }]], "done"];
  await say(guri, "@guri hello");
  expect(Object.values(JSON.parse(readFileSync(join(guri.dir, "boat.json"), "utf8")).machines)).toMatchObject([{ nono: true }]);
  rmSync(nono.release.dir, { recursive: true });
  Object.assign(RELEASE, { files: {} });
  await guri.stop();
  close(guri);
  await guri.plugins.forget();
  const other = turnOn(boat, {}, guri.dir);
  await other.unlock("emilia", PASSWORD);
  provider.answers = ["not this"];
  expect(await say(other, "@guri again")).toContain("could not finish: nono ran in this machine before");
  close(other);
}, 30_000);

test("a program that gets a key is not one that the agent can write", async () => {
  boat = openBoat();
  const guri = turnOn(boat);
  const ran = (command, more) => guri.call("host/boat/run", { command: [command], seconds: 30, home: ["HOME"], ...more }, at(guri));
  boat.program("asked", "#!/bin/sh\necho of the system");
  expect(await ran("asked")).toMatchObject({ output: "of the system\n", code: 0 });
  boat.program("housed", '#!/bin/sh\necho "$HOME"');
  expect((await ran("housed")).output).toMatch(/^\/var\/tmp\/guri-home-/);
  const [box] = boat.boxes;
  writeFileSync(join(box.home, "planted"), "#!/bin/sh\necho $KEY", { mode: 0o755 });
  expect((await ran(join(box.home, "planted"), { env: { KEY: "made-up" } })).output).toBe("made-up\n"); // as before, where nono never worked
  await guri.call("host/boat/note", { text: "", ran: true }, at(guri));
  const refused = await ran(join(box.home, "planted"), { env: { KEY: "real-key" } });
  expect([refused.code, refused.output, refused.errors]).toEqual([1, "", expect.stringContaining("can be written by the agent")]);
  close(guri);
}, 30_000);

test("the proxy ends when who started it is killed", async () => {
  const { release, ran, proxying } = open();
  const script = `const { protect } = await import("${join(import.meta.dir, "../../src/nono.js")}");
const guard = await protect(${JSON.stringify(release)}, "${newFolder()}");
await guard.proxy({ upstream: "https://api.example.com", header: "Authorization", format: "Bearer {}", paths: ["/v1/messages"] }, "real-key");
setInterval(() => {}, 1_000);`;
  const holder = Bun.spawn([process.execPath, "-e", script], { env: process.env });
  await until(() => ran().includes("pid=") && proxying());
  holder.kill("SIGKILL");
  await until(() => !proxying());
});

test("a proxy that does not listen yet ends too", async () => {
  const { release, ran, proxying } = open({ slow: true });
  const guard = await protect(release, newFolder());
  const starting = guard.proxy({ upstream: "https://api.example.com", header: "Authorization", format: "Bearer {}", paths: ["/v1/messages"] }, "real-key");
  await until(() => ran().includes("pid="));
  guard.close();
  await expect(starting).rejects.toThrow("does not start");
  await until(() => !proxying());
});

test("a turn of a machine where nono stopped working ends once, and says why", async () => {
  nono = openNono();
  boat = openBoat();
  const guri = turnOn(boat);
  Object.assign(RELEASE, nono.release);
  provider.answers = [[["bash", { command: "true" }]], "done"];
  await say(guri, "@guri hello");
  nono.break();
  provider.answers = ["not this"];
  expect(await say(guri, "@guri again")).toContain("could not finish: nono ran in this machine before");
  expect(JSON.stringify(guri.machines)).not.toContain("The keys are not hidden"); // nothing runs, so it is not said
  close(guri);
}, 30_000);

test("what was said of a machine without nono is not said of the one that is made after it is deleted", async () => {
  nono = openNono();
  nono.break();
  boat = openBoat();
  Object.assign(RELEASE, nono.release);
  const guri = turnOn(boat);
  provider.answers = [[["bash", { command: "true" }]], "done"];
  await say(guri, "@guri hello");
  const said = () => JSON.stringify(guri.machines);
  await until(() => said().includes("The keys are not hidden"), "it is said", 10_000);
  boat.boxes.splice(0, 1, { id: "bx_other", labels: {} }); // deleted: nothing of it is found, and the next one gets another id
  nono.break(false);
  provider.answers = [[["bash", { command: "true" }]], "done again"];
  expect(await say(guri, "@guri again")).toBe("done again");
  await until(() => said().includes("was deleted"), "the new one is said", 10_000);
  expect(said()).not.toContain("The keys are not hidden");
  close(guri);
}, 40_000);

/** Runs what a host with bash runs, with `system` for the folders of the system and the ones of an agent first in PATH. */
function inShell(program, ran, tools) {
  const [system, agent] = [newFolder(), newFolder()];
  for (const [name, code] of Object.entries({ timeout: 'shift 3\nexec "$@"', ...tools })) writeFileSync(join(system, name), `#!/bin/sh\n${code}\n`, { mode: 0o755 });
  writeFileSync(join(agent, "id"), "#!/bin/sh\necho of the agent\n", { mode: 0o755 });
  const script = scriptOf({ seconds: 10, ...program }, ":", ran).script.replaceAll("/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin", `${system}:/usr/bin:/bin`);
  return Bun.spawnSync(["/bin/bash", "-c", script], { env: { PATH: `${agent}:${system}:/usr/bin:/bin`, HOME: newFolder() } }).stdout.toString().trim();
}

test("a program of guri itself runs what is of the system, also where nono ran", () => {
  for (const ran of [false, true]) expect(inShell({ command: ["id", "-u"] }, ran, {})).toMatch(/^\d+$/);
});

test("a program that gets a key where nono never ran starts also with a node that does not take the flag", () => {
  const program = { command: ["sh", "-c", 'echo "flag=$NODE_OPTIONS"'], home: ["HOME"], under: [] };
  expect(inShell(program, false, { node: "exit 0" })).toBe("flag=--disable-sigusr1");
  expect(inShell(program, false, { node: "exit 9" })).toBe("flag=");
});

test("a program that gets a key under nono does not listen for a debugger, if its node takes the flag", () => {
  const under = ["/usr/bin/env", "-u", "NODE_OPTIONS"]; // as under.js, which drops it
  const program = { command: ["sh", "-c", 'echo "flag=$NODE_OPTIONS"'], home: ["HOME"], under };
  expect(inShell(program, true, { node: "exit 0" })).toBe("flag=--disable-sigusr1");
  expect(inShell(program, true, { node: "exit 9" })).toBe("flag=");
});

test("a container keeps that nono ran in it too", async () => {
  nono = openNono();
  Object.assign(RELEASE, nono.release);
  const there = openContainers();
  const guri = containers(there);
  provider.answers = [[["bash", { command: "true" }]], "done"];
  await say(guri, "@guri hello");
  expect(Object.values(JSON.parse(readFileSync(join(guri.dir, "containers.json"), "utf8")).containers)).toMatchObject([{ state: "on", nono: true }]);
  nono.break();
  provider.answers = ["not this"];
  expect(await say(guri, "@guri again")).toContain("could not finish: nono ran in this machine before");
  close(guri);
}, 30_000);

test("the commands of a turn run under it, and the machine says when they cannot", async () => {
  nono = openNono();
  boat = openBoat();
  const guri = turnOn(boat);
  const seen = watch(guri);
  const ran = async () => {
    provider.answers = [[["bash", { command: 'echo "wrapped=$GURI_WRAPPED$NODE_OPTIONS"' }]], "done"];
    await say(guri, "@guri run it");
    return provider.requests.at(-1).messages.at(-1).content[0].content;
  };
  Object.assign(RELEASE, nono.release, { url: "http://127.0.0.1:1/" }); // it cannot be downloaded
  expect(await ran()).toBe("wrapped=");
  expect(JSON.stringify(seen)).toContain("The keys are not hidden from the agents here");
  // It is in the conversation and in the page of the computers.
  expect(machineLines(guri.machines.map((one) => ({ ...one, called: one.bot })), Date.now()).map(({ text }) => text).join()).toMatch(/^The keys are not hidden from the agents in the computer of guri: /);
  expect(JSON.stringify(await guri.call("GET /settings", {}, { person: "emilia" }))).toContain("The keys are not hidden from the agents here");
  Object.assign(RELEASE, nono.release);
  expect(await ran()).toBe("wrapped=1");
  close(guri);
}, 30_000);
