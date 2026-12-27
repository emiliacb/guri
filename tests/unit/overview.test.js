/** The section of the settings with the computers of the agents. */
import { expect, test } from "bun:test";
import { loadOf } from "../../src/load.js";
import { readMachines } from "../../src/rows.js";
import { openBoat, runs, turnOn as boatOn } from "../boat.js";
import { openContainers, turnOn } from "../containers.js";
import { close, createGuri } from "../setup.js";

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
  expect(hers).toContain("1 computer");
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
  expect(await read("machines")).toContain("nothing-like-this is not installed in the gateway computer");
  expect(await read("plugins")).toContain("PATCH /containers/settings");
  close(guri);
});
