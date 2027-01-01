/** What is done before a computer stops, with the computers of tests/boat.js and the copies of plugins/files. */
import { afterEach, expect, test } from "bun:test";
import { at, openBoat, turnOn } from "../boat.js";
import { openBucket } from "../bucket.js";
import { close, until } from "../setup.js";

let boat;
let bucket;
afterEach(() => {
  boat.close();
  bucket.close();
});

/** `soon` says, as a host does, that the computer of an agent stops in a moment: what boat says is far away after a copy. */
function start({ room } = {}) {
  boat = openBoat();
  if (room) boat.room = room;
  boat.program("node", `#!/bin/sh\nBUN_RUNTIME_TRANSPILER_CACHE_PATH=0 exec ${process.execPath} "$@"\n`);
  const guri = turnOn(boat);
  bucket = openBucket();
  guri.config.plugins.files = { endpoint: bucket.url, bucket: bucket.name, access_key_id: bucket.id, pause: false };
  guri.saveConfig(guri.config);
  guri.keys["files-secret-key"] = bucket.secret;
  guri.readPaths();
  const told = [];
  guri.onNotice = (channel, text) => told.push(text.split(":")[1].trim());
  const who = (bot = "guri") => ({ ...at(guri, bot), host: "boat" });
  const runs = (command, bot) => guri.call("bash/run", { command }, who(bot));
  const soon = () => guri.call("agent/stops", { seconds: 0.2, again: 0.2 }, who());
  const records = () => [...bucket.objects.keys()].filter((name) => name.includes("/records/")).length;
  const sent = (end) => boat.requests.filter(({ path }) => path.endsWith(end)).length;
  return { guri, told, runs, soon, records, stops: () => sent("/stop") };
}

test("a host says when its computer stops, a while before", async () => {
  const { guri, runs } = start();
  const said = [];
  const path = guri.paths.get("agent/stops");
  const { run } = path;
  path.run = (input, who) => {
    said.push(input);
    return run(input, who);
  };
  await runs("true");
  const [{ seconds, again }] = said.slice(-1);
  expect([seconds > 1_600 && seconds < 1_700, again]).toEqual([true, 300]);
  close(guri);
});

test("a computer is copied before it stops, and then it stops", async () => {
  const { guri, told, runs, soon, records, stops } = start();
  await runs("echo hello > note");
  expect(records()).toBe(0);
  await soon();
  await until(() => stops() === 1, "the stop", 10_000);
  expect(records()).toBe(1);
  expect(boat.boxes[0].state).toBe("archived");
  expect(told).toEqual([]);
  close(guri);
}, 20_000);

test("while the copy fails the computer stays on, three times in all, and its person reads why", async () => {
  const { guri, told, runs, soon, records, stops } = start();
  await guri.call("PATCH /agents/:name", { name: "guri", fullname: "Guri Rivers" }, { person: "emilia" });
  await runs("true");
  const isTold = async () => (await guri.call("agent/place", {}, { ...at(guri), host: "boat" })).text.includes("copied to a bucket");
  expect(await isTold()).toBe(true);
  bucket.fail = { kind: "500" };
  const stays = () => boat.requests.filter(({ method, body }) => method === "PATCH" && body.ttlSeconds === 121).length;
  await soon();
  await until(() => stops() === 1, "the stop", 20_000);
  expect(stays()).toBe(2);
  expect(told).toEqual(["the computer of Guri Rivers stays on to try again, because its files could not be copied", "the computer of Guri Rivers stops without a copy of its last files"]);
  expect(records()).toBe(0);
  expect(await isTold()).toBe(false);
  close(guri);
}, 30_000);

test("a computer that makes room for another is copied first, and is not stopped while that fails", async () => {
  const { guri, told, records, stops, runs } = start({ room: 1 });
  await runs("echo of guri > note");
  bucket.fail = { kind: "500" };
  const other = runs("true", "helper");
  await until(() => told.length, "the line", 10_000);
  expect([stops(), told[0]]).toEqual([0, "the computer of guri stays on to try again, because its files could not be copied"]);
  bucket.fail = undefined;
  await other; // it asks again a while after
  expect([stops(), records()]).toEqual([1, 1]);
  close(guri);
}, 60_000);

test("a computer with a command that runs is not told to stop sooner", async () => {
  const { guri, runs } = start();
  await runs("true");
  const running = runs("sleep 1; echo done");
  await until(() => boat.commands.some(({ env }) => env?.GURI_COMMAND?.includes("sleep 1")));
  const sent = boat.requests.length;
  await guri.call("host/boat/stay", { seconds: 0.2 }, { ...at(guri), host: "boat" });
  expect(boat.requests.slice(sent).filter(({ method }) => method === "PATCH")).toEqual([]);
  expect(await running).toBe("done");
  close(guri);
});

test("a copy that fails while room is made leaves the stop that was coming, which tries again", async () => {
  const { guri, runs, records, stops } = start();
  await runs("echo hello > note");
  await guri.call("agent/stops", { seconds: 0.5, again: 0.2 }, { ...at(guri), host: "boat" });
  bucket.fail = { kind: "500" };
  const { channel } = at(guri);
  expect(await guri.call("agent/stops", { seconds: 0, bot: "guri", channel, holder: "emilia" }, { ...at(guri, "helper"), host: "boat" })).toEqual({ stop: false });
  bucket.fail = undefined;
  await until(() => stops() === 1, "the stop", 10_000);
  expect(records()).toBe(1);
  close(guri);
});

test("a host that fails to stop its computer is asked again, and the gateway goes on", async () => {
  const { guri, runs, soon, stops } = start();
  await runs("echo hello > note");
  const path = guri.paths.get("host/boat/stop");
  const { run } = path;
  path.run = async () => {
    path.run = run;
    throw new Error("no wind");
  };
  await soon();
  await until(() => stops() === 1, "the stop", 10_000);
  expect(guri.errors.all()).toHaveLength(1);
  close(guri);
}, 20_000);

test("without a plugin that does something first, a computer stops when its host always does", async () => {
  const { guri, runs, soon, stops } = start();
  delete guri.config.plugins.files;
  guri.saveConfig(guri.config);
  guri.readPaths();
  await runs("true");
  await soon();
  await Bun.sleep(600);
  expect(stops()).toBe(0);
  close(guri);
});
