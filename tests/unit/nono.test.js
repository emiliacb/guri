import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { protect, RELEASE } from "../../src/nono.js";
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
});

test("the proxy gets the key in its environment, and gives a substitute", async () => {
  const { release, ran } = open();
  const guard = await protect(release, newFolder());
  const { url, substitute } = await guard.proxy({ upstream: "https://api.example.com", header: "Authorization", format: "Bearer {}" }, "real-key");
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/model$/);
  const line = ran().split("\n").find((one) => one.startsWith("proxy"));
  expect(line).toContain(`key=real-key pass=${substitute}`);
  expect(line.split(" key=")[0]).not.toContain("real-key");
  guard.close();
  await until(() => !nono.proxying());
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
await guard.proxy({ upstream: "https://api.example.com", header: "Authorization", format: "Bearer {}" }, "real-key");
setInterval(() => {}, 1_000);`;
  const holder = Bun.spawn([process.execPath, "-e", script], { env: process.env });
  await until(() => ran().includes("pid=") && proxying());
  holder.kill("SIGKILL");
  await until(() => !proxying());
});

test("a proxy that does not listen yet ends too", async () => {
  const { release, ran, proxying } = open({ slow: true });
  const guard = await protect(release, newFolder());
  const starting = guard.proxy({ upstream: "https://api.example.com", header: "Authorization", format: "Bearer {}" }, "real-key");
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
  close(guri);
}, 30_000);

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
    provider.answers = [[["bash", { command: 'echo "wrapped=$GURI_WRAPPED"' }]], "done"];
    await say(guri, "@guri run it");
    return provider.requests.at(-1).messages.at(-1).content[0].content;
  };
  Object.assign(RELEASE, { files: {} });
  expect(await ran()).toBe("wrapped=");
  expect(JSON.stringify(seen)).toContain("The keys are not hidden from this agent here");
  Object.assign(RELEASE, nono.release);
  expect(await ran()).toBe("wrapped=1");
  close(guri);
}, 30_000);
