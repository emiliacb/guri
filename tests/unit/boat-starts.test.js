/** When the plugin boat starts machines, and what it does if there is no start or no place left. */
import { afterEach, expect, test } from "bun:test";
import { linkSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { at, lines, openBoat, renew, runs, turnOn, wake, watch } from "../boat.js";
import { close, until } from "../setup.js";

let boat;
afterEach(() => boat.close());

const createOn = (...how) => turnOn(boat, ...how);
const sentTo = (end) => boat.requests.filter(({ path }) => path.endsWith(end));

test("nobody starts a machine while the plan has no start left, and what a person wrote goes first", async () => {
  boat = openBoat();
  const guri = createOn();
  const seen = watch(guri);
  const freesAt = Date.now() + 1_500;
  boat.limits = { starts: { day: { limit: 200, used: 200, remaining: 0 } }, startWindowFull: { window: "day", freesAt: new Date(freesAt).toISOString() } };
  const ofBot = guri.call("program/run", { command: ["true"], seconds: 5 }, { ...at(guri, "helper"), person: "guri", starter: "emilia", wrote: false });
  await until(() => seen.at(-1)?.[0].again);
  const ofPerson = wake(guri);
  await until(() => seen.at(-1)?.length === 2);
  expect(lines(seen)[0]).toMatch(/^Starting the computer of \w+ for this channel: the starts of the plan of Boat are used up for now\. It tries again in \ds$/);
  await Bun.sleep(300);
  expect(sentTo("/limits")).toHaveLength(1);
  expect(boat.boxes).toHaveLength(0);
  boat.limits = {};
  await Promise.all([ofBot, ofPerson]);
  expect(Date.now()).toBeGreaterThanOrEqual(freesAt);
  expect(boat.boxes.map(({ labels }) => labels.agent)).toEqual(["guri", "helper"]);
  close(guri);
});

test("a start that is paid apart is never made, and it says until when", async () => {
  boat = openBoat();
  const guri = createOn();
  const seen = watch(guri);
  boat.limits = { nextStartDollars: 0.03, startWindowFull: { window: "hour", freesAt: new Date(Date.now() + 1_800_000).toISOString() } };
  await expect(wake(guri)).rejects.toThrow(/the machine of guri did not start: Boat: the plan has no start left \(rate_limited\)\. It can be tried again in 1[78]\d\d s/);
  await expect(wake(guri, "helper")).rejects.toThrow("no start left");
  expect(sentTo("/limits")).toHaveLength(1);
  expect(boat.boxes).toHaveLength(0);
  expect(lines(seen)[0]).toBe("The computer of guri did not start: the starts of the plan of Boat are used up for now. Write to @guri again in 30 min");
  close(guri);
});

test("a tenth of the starts of a day is only for what a person just wrote, and the others go one by one", async () => {
  boat = openBoat();
  const guri = createOn();
  boat.limits = { starts: { day: { limit: 200, used: 170, remaining: 30 } } };
  await wake(guri);
  await until(() => guri.hosts.rooms.boat?.starts !== undefined);
  const { turns, starts, again, next } = guri.hosts.rooms.boat;
  expect([turns, starts]).toEqual([100, 9]);
  expect([(again - Date.now()) / 60_000, (next - Date.now()) / 60_000].map(Math.round)).toEqual([1_440, 7]);
  boat.limits = { starts: { day: { limit: 200, used: 180, remaining: 20 } } };
  await expect(guri.call("program/run", { command: ["true"], seconds: 5 }, { ...at(guri, "helper"), wrote: false })).rejects.toThrow("for people (kept). It can be tried again in 86");
  await wake(guri, "helper");
  expect(boat.boxes.map(({ labels }) => labels.agent)).toEqual(["guri", "helper"]);
  close(guri);
});

test("with too many machines at once, the one that was used least recently and does nothing gives its place", async () => {
  boat = openBoat();
  const guri = createOn();
  boat.room = 2;
  await runs(guri, "echo kept > note");
  await wake(guri, "helper");
  await runs(guri, "true", "guri", "guri/emilia");
  const [first, second, third] = boat.boxes;
  expect([first, second, third].map(({ state }) => state)).toEqual(["archived", "ready", "ready"]);

  const long = runs(guri, "sleep 1", "helper");
  expect(await runs(guri, "cat note")).toBe("kept");
  expect([first, second, third].map(({ state }) => state)).toEqual(["ready", "ready", "archived"]);
  await long;

  const seen = watch(guri, "emilia", "guri/emilia");
  const busy = Promise.all([runs(guri, "sleep 1", "helper"), runs(guri, "sleep 1")]);
  const waits = runs(guri, "true", "guri", "guri/emilia");
  await until(() => seen.at(-1)?.[0].again);
  expect(lines(seen)[0]).toContain("too many computers are on at the same time for the plan of Boat. It tries again in");
  const calls = boat.requests.length;
  await Bun.sleep(700);
  expect(boat.requests).toHaveLength(calls);
  await busy;
  close(guri);
  waits.catch(() => {});
}, 20_000);

test("when it cannot be asked whether a machine is busy, the start waits for a place as with none", async () => {
  boat = openBoat();
  const guri = createOn();
  const seen = watch(guri);
  await wake(guri);
  const working = guri.paths.get("agent/working");
  const { run } = working;
  working.run = () => { throw new Error("it cannot say"); };
  boat.fail = ({ method, path }) => method === "POST" && path === "/sandboxes" ? { status: 429, code: "limit_reached", after: 1 } : undefined;
  const waits = wake(guri, "helper");
  await until(() => seen.at(-1)?.find(({ bot }) => bot === "helper")?.again);
  working.run = run;
  boat.fail = () => undefined;
  await waits;
  expect(boat.boxes).toHaveLength(2);
  close(guri);
});

test("a machine that cannot be stopped gives no place, and the next idle one does", async () => {
  boat = openBoat();
  const guri = createOn();
  boat.room = 2;
  await wake(guri);
  await wake(guri, "helper");
  const [first] = boat.boxes;
  boat.fail = ({ path }) => path === `/sandboxes/${first.id}/stop` ? { status: 500, code: "internal_error" } : undefined;
  await wake(guri, "guri", "guri/emilia");
  expect(boat.boxes.map(({ state }) => state)).toEqual(["ready", "archived", "ready"]);
  expect(sentTo(`/${first.id}/stop`).length).toBeGreaterThan(0);
  close(guri);
});

test("each start is told to boat once, and it is saved why it was", async () => {
  boat = openBoat();
  const guri = createOn();
  await wake(guri);
  boat.boxes[0].stopsAt = 0;
  boat.lateMs = 1_200; // it goes on saying that it is archived
  await renew(guri);
  await wake(guri);
  expect(sentTo("/resume")).toHaveLength(1);
  const { starts } = JSON.parse(readFileSync(join(guri.dir, "boat.json"), "utf8"));
  expect(starts.map(({ cause, machine }) => [cause, machine.split("/")[0]])).toEqual([["new", "guri"], ["woken", "guri"]]);
  close(guri);
});

test("what the plugin remembers is never half written: each time is another file", async () => {
  boat = openBoat();
  const guri = createOn();
  const [path, link] = ["boat.json", "before.json"].map((name) => join(guri.dir, name));
  const saves = async (does) => {
    linkSync(path, link); // the file of now, which a write in its place would change
    const before = readFileSync(link, "utf8");
    await does();
    expect(readFileSync(path, "utf8")).not.toBe(before);
    expect(readFileSync(link, "utf8")).toBe(before);
    unlinkSync(link);
  };
  await guri.call("boat/reset");
  await saves(() => wake(guri));
  await saves(() => guri.call("boat/reset"));
  close(guri);
});

test("what an agent is asked keeps its machine on, and starts none", async () => {
  boat = openBoat();
  const guri = createOn();
  await renew(guri);
  expect(boat.requests).toHaveLength(0);
  await wake(guri);
  boat.boxes[0].stopsAt = Date.now() + 5_000;
  await renew(guri);
  expect(boat.boxes[0].stopsAt - Date.now()).toBeGreaterThan(1_700_000);
  close(guri);
});

test("with a key that cannot read the limits the machines start, the owner is told once, and a rejection is obeyed", async () => {
  boat = openBoat();
  const guri = createOn();
  const notices = [];
  guri.onNotice = (_, text, person) => notices.push([person, text]);
  let refused = false;
  boat.fail = ({ method, path }) => path.endsWith("/limits") ? { status: 403, code: "forbidden" } : refused && method === "POST" && path === "/sandboxes" ? { status: 429, code: "rate_limited", after: 3_600 } : undefined;
  await wake(guri);
  await wake(guri, "helper");
  expect(boat.boxes).toHaveLength(2);
  expect(notices).toEqual([[guri.owner(), expect.stringContaining("Boat could charge the ones over the plan")]]);
  refused = true;
  await expect(wake(guri, "guri", "guri/emilia")).rejects.toThrow("It can be tried again in 3600 s");
  const calls = boat.requests.filter(({ method }) => method === "POST").length;
  await expect(wake(guri, "helper", "guri/emilia")).rejects.toThrow(/tried again in 3\d\d\d s/);
  expect(boat.requests.filter(({ method }) => method === "POST")).toHaveLength(calls);
  close(guri);
});

test("a command that was stopped while it waited starts no machine", async () => {
  boat = openBoat();
  const guri = createOn();
  const seen = watch(guri);
  boat.limits = { starts: { day: { limit: 200, used: 200, remaining: 0 } }, startWindowFull: { window: "day", freesAt: new Date(Date.now() + 1_000).toISOString() } };
  const over = new AbortController();
  const stopped = guri.call("program/run", { command: ["true"], seconds: 5 }, { ...at(guri), signal: over.signal });
  stopped.catch(() => {});
  await until(() => seen.at(-1)?.[0].again);
  const other = wake(guri, "helper");
  over.abort();
  boat.limits = {};
  await expect(stopped).rejects.toThrow("aborted");
  await other;
  expect(boat.boxes.map(({ labels }) => labels.agent)).toEqual(["helper"]);
  expect(seen.at(-1).map(({ bot }) => bot)).toEqual(["helper"]);
  close(guri);
});

test("a machine that somebody deleted in boat gives no place, and the next one does", async () => {
  boat = openBoat();
  const guri = createOn();
  boat.room = 2;
  await wake(guri);
  await wake(guri, "helper");
  Object.assign(boat.boxes[0], { id: "bx_other", labels: {} }); // of somebody else now, and it is still on
  await wake(guri, "guri", "guri/emilia");
  expect(boat.boxes.map(({ state }) => state)).toEqual(["ready", "archived", "ready"]);
  expect(sentTo("/stop")).toHaveLength(2);
  close(guri);
});
