/** A program of containers that does not run is as one that is not there. */
import { expect, test } from "bun:test";
import { readMachines } from "../../src/rows.js";
import { newFolder } from "../folders.js";
import { openContainers, turnOn } from "../containers.js";
import { close } from "../setup.js";

test("one that does not run is not used, and says to open it, also when joining", async () => {
  const there = openContainers();
  there.off();
  const guri = turnOn(there);
  await readMachines(guri);
  expect(() => guri.hosts.check("containers", "emilia")).toThrow("containers is not running: open it");
  const { openComputer } = await guri.plugins.load("containers");
  await expect(openComputer({ url: "http://127.0.0.1:1", settings: { program: there.program }, plugins: { own: newFolder() } })).rejects.toThrow("is not running");
  await expect(openComputer({ url: "http://127.0.0.1:1", settings: { program: "nothing-like-this" }, plugins: { own: newFolder() } })).rejects.toThrow("nothing-like-this is not installed");
  close(guri);
});
