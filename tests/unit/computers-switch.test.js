/** What the switch of the window does with the computer: it joins without a code and leaves when it is turned off. The machine is the one of tests/machine.js, so it is tried in any system. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Plugins } from "../../src/plugins.js";
import { RELEASE } from "../../src/nono.js";
import { newFolder } from "../folders.js";
import { openMachine } from "../machine.js";
import { openNono } from "../nono.js";
import { close, createGateway, until } from "../setup.js";

const included = { ...RELEASE };
const guri = createGateway();
let nono;
let machine;
let openComputer;
beforeAll(async () => {
  nono = openNono();
  Object.assign(RELEASE, nono.release);
  const plugin = await guri.plugins.load("machine");
  ({ openComputer } = plugin);
  machine = openMachine(plugin.LINUX);
});
afterAll(() => {
  machine.close();
  Object.assign(RELEASE, included);
  nono.close();
  guri.close();
  close(guri);
});

const places = async () => (await guri.call("host/computer/status")).places;
const areOn = async () => (await places()).map(({ person, away }) => `${person}${away ? " away" : ""}`);

/** `folder` is the ~/.guri of the computer. */
async function turnOn(person, folder, more = { isNew: true }) {
  const computer = { said: [], codes: 0, ended: false };
  computer.stop = await openComputer({
    url: guri.url, plugins: new Plugins(folder), print: (text) => computer.said.push(text), ended() { computer.ended = true; },
    call(path, input) {
      computer.codes++;
      return guri.call(path, input, { person });
    }, ...more,
  });
  await until(() => computer.said.some((text) => text.startsWith("Connected")), "it connects");
  return computer;
}
const hasToken = (folder, name = "window.json") => readdirSync(join(folder, "computer")).some((one) => existsSync(join(folder, "computer", one, name)));

test("the settings name the program that does it", async () => {
  const { sections } = await guri.call("GET /settings", {}, { person: "ana" });
  const add = sections.find(({ name }) => name === "machines").groups.flatMap(({ options }) => options).find(({ title }) => title === "Add a computer");
  expect(add.here).toBe("join");
});

test("closed it is away and comes back with no code, and turned off it is gone", async () => {
  const folder = newFolder();
  const first = await turnOn("ana", folder);
  expect(await areOn()).toEqual(["ana"]);
  expect(first.codes).toBe(1);
  await first.stop();
  await until(async () => (await areOn()).join() === "ana away");
  const second = await turnOn("ana", folder, {});
  expect(second.codes).toBe(0);
  expect(await areOn()).toEqual(["ana"]);
  await second.stop({ off: true });
  expect(await areOn()).toEqual([]);
  expect(hasToken(folder)).toBe(false);
  expect(second.ended).toBe(false);
});

test("who turns it on never gets the computer of who used it before", async () => {
  const folder = newFolder();
  const first = await turnOn("ana", folder);
  await first.stop();
  const second = await turnOn("emilia", folder);
  expect((await areOn()).toSorted()).toEqual(["ana away", "emilia"]);
  await second.stop({ off: true });
  expect(await areOn()).toEqual(["ana away"]);
  await guri.call("DELETE /computers/:computer", { computer: (await places())[0].id }, { person: "ana" });
});

test("the window and guri join on one computer are two, and one does not end the other", async () => {
  const folder = newFolder();
  const { code } = await guri.call("POST /computers/codes", {}, { person: "ana" });
  const joined = await turnOn("ana", folder, { call: undefined, openTerminal: () => ({ ask: async () => code, close() {} }) });
  const window = await turnOn("ana", folder);
  expect(await areOn()).toEqual(["ana", "ana"]);
  await window.stop({ off: true });
  expect(await areOn()).toEqual(["ana"]);
  expect([hasToken(folder), hasToken(folder, "token.json")]).toEqual([false, true]);
  await joined.stop({ off: true });
  expect(await areOn()).toEqual([]);
});

test("turned off, what an agent runs there ends", async () => {
  const computer = await turnOn("ana", newFolder());
  const ran = guri.call("host/computer/run", { command: ["/bin/sh", "-c", "sleep 61.23"], seconds: 100 }, { bot: "guri", person: "ana", channel: guri.channelId("terminal") });
  const failed = expect(ran).rejects.toThrow("was disconnected");
  const isRunning = () => Bun.spawnSync(["pgrep", "-f", "sleep 61[.]23"]).success;
  await until(isRunning, "it runs", 20_000);
  await computer.stop({ off: true });
  await failed;
  await until(() => !isRunning(), "it ended", 20_000);
});

test("disconnected in the settings, it ends and says so", async () => {
  const folder = newFolder();
  const computer = await turnOn("ana", folder);
  await guri.call("DELETE /computers/:computer", { computer: (await places())[0].id }, { person: "ana" });
  await until(() => computer.ended, "it ended", 20_000);
  expect(computer.said.at(-1)).toContain("turn it on again");
  expect(hasToken(folder)).toBe(false);
  await computer.stop();
});

test("a wrong token takes nothing away", async () => {
  const response = await fetch(`${guri.url}/computers`, { method: "DELETE", body: JSON.stringify({ token: "wrong" }) });
  expect(response.status).toBe(401);
});
