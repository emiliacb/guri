/** The copies of the computers that the agents use, with the computers of tests/boat.js and the S3 of tests/bucket.js. */
import { afterAll, afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { at, openBoat, RUN, turnOn } from "../boat.js";
import { openBucket } from "../bucket.js";
import { close, provider, say, until } from "../setup.js";

const { run, waiting } = await import("../../plugins/files/files.js"); // only after guri, which says where its own package is

const usual = { ...waiting };
waiting.after = 100;
afterAll(() => Object.assign(waiting, usual));
let boat;
let bucket;
afterEach(() => {
  boat?.close();
  bucket.close();
  boat = undefined;
});

function filesOn(guri) {
  bucket = openBucket();
  guri.config.plugins = { ...guri.config.plugins, files: { endpoint: bucket.url, bucket: bucket.name, access_key_id: bucket.id, pause: false } };
  guri.saveConfig(guri.config);
  guri.keys["files-secret-key"] = bucket.secret;
  guri.readPaths();
  const told = [];
  guri.onNotice = (channel, text, person) => told.push({ channel, text, person });
  return told;
}

function start(ms = 600) {
  waiting.ms = ms;
  boat = openBoat();
  boat.program("node", `#!/bin/sh\nBUN_RUNTIME_TRANSPILER_CACHE_PATH=0 exec ${process.execPath} "$@"\n`);
  const guri = turnOn(boat);
  const told = filesOn(guri);
  const who = { ...at(guri), host: "boat" };
  const runs = (command) => guri.call("bash/run", { command }, who);
  const records = () => [...bucket.objects.keys()].filter((name) => name.includes("/records/")).length;
  /** Boat gives another disk. */
  const loseDisk = () => {
    const { home } = boat.boxes[0];
    rmSync(home, { recursive: true });
    mkdirSync(join(home, "workspace"), { recursive: true });
  };
  return { guri, told, who, runs, records, loseDisk };
}

test("a computer is copied after its commands, and one that lost its disk gets its files before the next command", async () => {
  const { guri, told, runs, records, loseDisk } = start();
  expect(await runs("echo hello > note; cat note")).toBe("hello");
  await until(() => records() === 1);
  const sent = boat.commands.length;
  await Bun.sleep(600); // a copy that asked for another one would go on without end
  expect(boat.commands.length).toBe(sent);
  loseDisk();
  expect(await runs("cat note")).toBe("hello");
  expect(told).toEqual([]);
  close(guri);
});

test("a command that is cut is copied after all the same", async () => {
  const asked = [];
  const call = async (path) => {
    asked.push(path);
    if (path === "program/run") throw new Error("cut");
    return { text: "pass" };
  };
  bucket = openBucket();
  await expect(run({ command: ["true"] }, { dir: "cut", bot: "guri", channel: 1, person: "emilia", host: "there", settings: { endpoint: bucket.url, bucket: bucket.name, access_key_id: bucket.id }, call })).rejects.toThrow("cut");
  expect(asked).toEqual(["program/run", "pass/keep"]);
});

test("who gets the name of a person who was removed gets nothing of their copies, not even of the one that was going to be made", async () => {
  const { guri, records } = start();
  const hers = (command) => guri.call("bash/run", { command }, { ...at(guri, "guri", "terminal", "ana"), host: "boat" });
  await hers("echo private > note");
  await until(() => records() === 1);
  await hers("echo late > other");
  guri.sessions.remove("ana", "emilia");
  guri.editPassword("ana", "another password", "emilia");
  expect(await hers("cat note other 2>&1")).not.toMatch(/private|late/);
  await hers("echo new > mine");
  await until(() => records() === 3); // two of before, with the late one
  const { home } = boat.boxes.at(-1);
  rmSync(home, { recursive: true });
  mkdirSync(join(home, "workspace"), { recursive: true });
  expect(await hers("cat mine; ls")).toBe("new\nmine");
  close(guri);
});

test("what an agent runs in its turn is copied", async () => {
  const { guri, records } = start();
  provider.answers.push(RUN, "done");
  expect(await say(guri, "@guri run it")).toBe("done");
  await until(() => records() === 1);
  close(guri);
});

test("while the bucket does not answer nothing runs in a new computer that has copies, and its person reads one line", async () => {
  const { guri, told, who, runs, records, loseDisk } = start();
  await runs("echo hello > note");
  await until(() => records() === 1);
  bucket.fail = { kind: "500" };
  expect(await runs("cat note")).toBe("hello"); // one that is already open goes on
  await until(() => told.length, "its last copy fails", 10_000);
  loseDisk();
  told.length = 0;
  for (let tries = 0; tries < 2; tries++) await expect(runs("echo new > note")).rejects.toThrow("the files of your computer are not back yet");
  expect(existsSync(join(boat.boxes[0].home, "workspace", "note"))).toBe(false);
  expect(told).toHaveLength(1);
  expect(told[0]).toMatchObject({ channel: who.channel, person: "emilia" });
  expect(told[0].text).toStartWith("Files: the files of the computer of guri are not back yet, so no command runs there");
  expect(told[0].text).not.toContain("http");
  bucket.fail = undefined;
  expect(await runs("cat note")).toBe("hello");
  expect(told).toHaveLength(1);
  close(guri);
});

test("a bucket that gives the files back and takes no new ones is said, though a command had said that they were not back", async () => {
  const { guri, told, runs, records, loseDisk } = start();
  await runs("echo hello > note");
  await until(() => records() === 1);
  await Bun.sleep(300);
  waiting.after = 3_000;
  await runs("true");
  waiting.after = 100;
  loseDisk();
  bucket.fail = { kind: "500" };
  await expect(runs("cat note")).rejects.toThrow("not back yet");
  writeFileSync(join(boat.boxes[0].home, "workspace", "new"), "new");
  bucket.fail = { method: "PUT", match: "/packs/", kind: "500" };
  await until(() => told.length > 1, "it is said", 20_000);
  expect(told.map(({ text }) => text.slice(0, 62))).toEqual(["Files: the files of the computer of guri are not back yet, so ", "Files: the files of the computer of guri were not copied: the b"].map((text) => text.slice(0, 62)));
  close(guri);
});

test.each([["comes back", { kind: "500" }, 1_500], ["is slow", { match: "/packs/", method: "GET", kind: "slow", ms: 1_500 }, 0]])("commands wait for the files of a new computer while the bucket %s", async (_, fail, ms) => {
  const { guri, told, runs, records, loseDisk } = start(20_000);
  await runs("echo hello > note");
  await until(() => records() === 1);
  loseDisk();
  bucket.fail = fail;
  if (ms) setTimeout(() => { bucket.fail = undefined; }, ms);
  expect(await Promise.all([runs("cat note"), runs("cat note")])).toEqual(["hello", "hello"]);
  expect(told.map(({ text }) => text.slice(0, 62))).toEqual(ms ? ["Files: the files of the computer of guri are not back yet, so "] : []);
  close(guri);
});

test("a computer that has no copies does not wait, nor one whose person turned off the plugin", async () => {
  const { guri, told, runs, records, loseDisk } = start(20_000);
  bucket.fail = { kind: "500" };
  expect(await runs("echo hello > note; cat note")).toBe("hello");
  expect(await runs("ls")).toBe("note");
  expect(told).toHaveLength(1);
  expect(told[0].text).toStartWith("Files: the files of the computer of guri were not brought back:");
  bucket.fail = undefined;
  await runs("true");
  await until(() => records() === 1);
  loseDisk();
  bucket.fail = { kind: "500" };
  guri.config.plugins.files.enabled = false;
  guri.readPaths();
  expect(await runs("echo still here")).toBe("still here");
  close(guri);
});

test("a new file and the old one with its name both stay, and the notice names them", async () => {
  const { guri, told, runs, records, loseDisk } = start();
  await runs("echo old > note.md");
  await until(() => records() === 1);
  loseDisk();
  writeFileSync(join(boat.boxes[0].home, "workspace", "note.md"), "new\n");
  expect(await runs("cat note.md 'note (old).md'")).toBe("new\nold");
  expect(told.map(({ text }) => text)).toEqual(["Files: the files of the computer of guri are back, and some had a new one with the same name. Both are there: workspace/note.md, whose old one is now workspace/note (old).md"]);
  close(guri);
});

test("a whole turn does not run in a new computer without its files, and is not tried again and again", async () => {
  const { guri, told, records, loseDisk } = start();
  provider.answers = [[["bash", { command: "sleep 0.5; echo hello > note" }]], "done"];
  expect(await say(guri, "@guri run it")).toBe("done");
  await until(() => records() === 2);
  await Bun.sleep(300); // the last copy has ended
  loseDisk();
  told.length = 0;
  bucket.fail = { kind: "500" };
  const { length } = provider.requests;
  expect(await say(guri, "@guri run it")).toContain("not back yet");
  expect(provider.requests).toHaveLength(length);
  expect(told.map(({ text }) => text.slice(0, 62))).toEqual(["Files: the files of the computer of guri are not back yet, so "]);
  close(guri);
});

test("a turn that runs whole in the computer has the files of before, and what it writes is copied", async () => {
  const { guri, records, loseDisk } = start();
  provider.answers = [[["bash", { command: "sleep 0.5; echo hello > note" }]], "done"];
  expect(await say(guri, "@guri run it")).toBe("done");
  await until(() => records() === 2); // one as it began, and one of what it wrote
  loseDisk();
  provider.answers = [[["bash", { command: "cat note" }]], "done"];
  await say(guri, "@guri run it");
  expect(provider.requests.at(-1).messages.at(-1).content[0].content).toBe("hello");
  expect(boat.commands.filter(({ detached }) => detached)).toHaveLength(2);
  close(guri);
});
