import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { protect, RELEASE } from "../../src/nono.js";
import { openBoat, turnOn, watch } from "../boat.js";
import { newFolder } from "../folders.js";
import { openNono } from "../nono.js";
import { close, provider, say, until } from "../setup.js";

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

test("where it ran before and does not now, nothing runs", async () => {
  const { release, break: breaks } = open();
  await protect(release, newFolder());
  breaks();
  const guard = await protect(release, newFolder());
  expect(guard.broken).toContain("nono ran in this machine before and does not now");
  expect(() => guard.wrap(["true"], {})).toThrow("no Landlock here");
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
  nono.break();
  expect(await ran()).toContain("nono ran in this machine before and does not now");
  close(guri);
}, 30_000);
