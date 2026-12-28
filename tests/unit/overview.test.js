/** The section of the settings with the computers of the agents. */
import { expect, test } from "bun:test";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadOf } from "../../src/load.js";
import { readMachines } from "../../src/rows.js";
import { openBoat, runs, turnOn as boatOn } from "../boat.js";
import { openContainers, turnOn } from "../containers.js";
import { close, createGuri } from "../setup.js";

const computersOf = (section) => section.groups[0].options[0].items[0].items;
const piecesOf = (section) => computersOf(section).flatMap(({ items }) => items);

test("each computer has what works in it, and says if it is free or full", async () => {
  const guri = createGuri();
  const add = (path, run, more) => guri.paths.set(path, { path, run, ...more });
  const channel = guri.channelId("terminal");
  add("host/far/run", () => {}, { title: "Far" });
  add("host/far/list", () => ["asleep", "on"].map((state, i) => ({ bot: ["guri", "helper"][i], channel, person: "emilia", state })));
  add("host/far/room", () => ({ turns: 1 }));
  await readMachines(guri);
  const [section] = (await guri.call("GET /settings", { section: "machines" }, { person: "emilia" })).sections;
  const far = computersOf(section).find(({ title }) => title === "Far");
  expect(far.state).toBe("full");
  expect(far.items.map(({ state }) => state)).toEqual(["on", "asleep"]);
  close(guri);
});

test("a load is only asked for while the section is, and each person sees their own computers", async () => {
  const guri = createGuri();
  const asked = [];
  const add = (path, run, more) => guri.paths.set(path, { path, run, ...more });
  const channel = guri.channelId("terminal");
  const one = { bot: "guri", channel, state: "on", until: Date.now() + 60_000 };
  add("host/far/run", () => {}, { title: "Far" });
  add("host/far/list", () => [{ ...one, person: "emilia" }, { ...one, person: "ana", state: "asleep" }]);
  add("host/far/status", ({ load }) => {
    asked.push(load);
    return { places: [{ facts: ["small computers"] }], loads: load ? [{ bot: "guri", channel, person: "emilia", cpu: 0.5 }] : [] };
  });
  await readMachines(guri);
  const read = async (person, section) => JSON.stringify((await guri.call("GET /settings", { section }, { person })).sections.find(({ name }) => name === "machines"));

  expect(await read("emilia")).not.toContain("Processor");
  expect(asked).toEqual([false]);
  expect(await read("emilia", "machines")).toContain("Processor");
  const hers = await read("ana", "machines");
  expect(hers).toContain("0 environments on");
  expect(hers).not.toContain("emilia");
  expect(hers).not.toContain("Processor");
  close(guri);
});

test("what could not be read of a load is not there", () => {
  expect(loadOf("cpu 0.25\nmemory 100 400\n")).toEqual({ cpu: 0.25, memory: [100, 400], disk: undefined });
  expect(loadOf()).toEqual({ cpu: undefined, memory: undefined, disk: undefined });
});

test("a host measures its computer that is on where it is, and starts nothing", async () => {
  const boat = openBoat();
  const there = openContainers();
  for (const [name, guri] of [["boat", boatOn(boat)], ["containers", turnOn(there)]]) {
    await runs(guri, "true");
    const made = name === "boat" ? () => boat.requests.length : () => there.calls("exec").length;
    const before = made();
    const { loads } = await guri.call(`host/${name}/status`, { load: true });
    expect(loads.map(({ bot, person }) => `${bot} ${person}`)).toEqual(["guri emilia"]);
    expect(made()).toBe(before + 1);
    close(guri);
  }
  expect(there.calls("run")).toHaveLength(1);
  boat.stop?.();
});

test("the program of the containers is chosen in the settings, and one that is not there is said", async () => {
  const guri = turnOn(openContainers());
  const who = { person: "emilia" };
  await guri.call("PATCH /containers/settings", { program: "nothing-like-this" }, who);
  expect(guri.config.plugins.containers.program).toBe("nothing-like-this");
  const read = async (section) => JSON.stringify((await guri.call("GET /settings", { section }, who)).sections);
  expect(await read("machines")).toContain("nothing-like-this is not installed");
  expect(await read("plugins")).toContain("PATCH /containers/settings");
  await guri.call("PATCH /containers/settings", { program: "" }, who);
  expect(guri.config.plugins.containers.program).toBe("docker");
  close(guri);
});

test("a computer that hangs has a row with no meters, and the others keep theirs", async () => {
  const there = openContainers();
  const guri = turnOn(there);
  await runs(guri, "true");
  await runs(guri, "true", { bot: "helper" });
  const program = join(there.root, "bin", "hangs-once");
  writeFileSync(program, `#!/bin/bash\nif mkdir "${there.root}/hung" 2>/dev/null; then exec sleep 30; fi\necho "cpu 0.5"\n`);
  chmodSync(program, 0o755);
  guri.config.plugins.containers.program = program;
  await readMachines(guri);
  const [section] = (await guri.call("GET /settings", { section: "machines" }, { person: "emilia" })).sections;
  const rows = piecesOf(section).map(({ options }) => options[0]);
  expect(rows.map(({ meters }) => meters.length).sort()).toEqual([0, 1]);
  close(guri);
}, 10_000);

test("a host that fails or does not answer says so, with why, and is not ready", async () => {
  const guri = createGuri();
  const add = (name, status) => {
    guri.paths.set(`host/${name}/run`, { path: `host/${name}/run`, run: () => {}, title: name });
    guri.paths.set(`host/${name}/list`, { path: `host/${name}/list`, run: () => [] });
    guri.paths.set(`host/${name}/status`, { path: `host/${name}/status`, run: status });
  };
  add("broken", () => { throw new Error("its key was refused\nat line 3"); });
  add("silent", () => new Promise(() => {}));
  const [section] = (await guri.call("GET /settings", { section: "machines" }, { person: "emilia" })).sections;
  const rowOf = (name) => computersOf(section).find(({ title }) => title === name).options[0];
  expect(rowOf("broken")).toMatchObject({ title: "Does not answer", help: "its key was refused" });
  expect(rowOf("silent")).toMatchObject({ title: "Does not answer", help: "it did not answer" });
  close(guri);
}, 10_000);
