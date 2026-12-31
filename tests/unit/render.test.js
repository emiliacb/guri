/** The plugin render, against the one of tests/render.js. It never reaches Render. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { copyFileSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readMachines } from "../../src/rows.js";
import { KEY, openRender, runs, turnOn } from "../render.js";
import { close, createData, createGuri } from "../setup.js";

let render;
let guri;
beforeEach(() => { render = openRender(); });
afterEach(() => {
  close(guri);
  return render.close();
});

/** The gateway opens again: another folder, because the plugin keeps in memory what it knows of each one. */
function openAgain(options) {
  const dir = createData();
  copyFileSync(join(guri.dir, "render.json"), join(dir, "render.json"));
  close(guri);
  guri = turnOn(render, options, dir);
}
const HERE = ["guri", "terminal", "emilia", { host: "render" }]; // as a message says it. Without it guri looks for another place
const saved = () => JSON.parse(readFileSync(join(guri.dir, "render.json"), "utf8"));
const made = () => render.requests.filter(({ method, path }) => method === "POST" && path === "/services");
const machines = async () => {
  await readMachines(guri);
  return guri.machines.map(({ bot, person, state, text }) => ({ bot, person, state, ...(text && { text }) }));
};
const apart = async () => (await guri.call("GET /render/settings", {}, { person: "emilia" })).options[0].value;

test("each person gets one service, and each agent and channel a home of its own in it", async () => {
  guri = turnOn(render);
  guri.create("terminal/trip", "emilia");
  expect(await apart()).toBe("Not known yet");
  await Promise.all([runs(guri, "echo one > note"), runs(guri, "echo two > note", "guri", "terminal/trip")]);
  await runs(guri, "echo three > note", "guri", "terminal", "ana");
  expect(await runs(guri, "cat note; echo $WRAPPED")).toBe("one\n1");
  expect(await runs(guri, "cat note", "guri", "terminal/trip")).toBe("two");
  expect(await runs(guri, "cat note", "guri", "terminal", "ana")).toBe("three");
  expect(made()).toHaveLength(2);
  expect(new Set((await machines()).map(({ person, state }) => `${person} ${state}`))).toEqual(new Set(["emilia on", "ana on"]));
  expect(await apart()).toBe("Yes");
});

test("a service is free, says nothing of its person, and has no key and no token", async () => {
  guri = turnOn(render);
  await runs(guri, "true");
  const [{ body }] = made();
  expect(body).toMatchObject({ type: "web_service", ownerId: "tea-1", image: { ownerId: "tea-1" }, serviceDetails: { runtime: "image", plan: "free" } });
  expect(body.name).toMatch(/^guri-[0-9a-f]{20}$/);
  const { token } = saved().services.emilia;
  for (const secret of [KEY, token, "emilia"]) expect(JSON.stringify(body)).not.toContain(secret);
  expect(statSync(join(guri.dir, "render.json")).mode & 0o777).toBe(0o600);
  expect(await runs(guri, "env")).not.toMatch(new RegExp(`${KEY}|${token}|GURI_HASH`));
});

test("only who has the token gets something from a service", async () => {
  guri = turnOn(render);
  await runs(guri, "echo private > note");
  const url = `http://127.0.0.1:${render.services[0].port}`;
  const program = JSON.stringify({ id: "a".repeat(24), command: ["touch", join(guri.dir, "entered")], seconds: 5 });
  for (const headers of [{}, { authorization: "Bearer guess" }, { authorization: `Bearer ${render.services[0].body.envVars[0].value}` }]) {
    const response = await fetch(`${url}/run/1`, { method: "POST", headers, body: program });
    expect([response.status, await response.text()]).toEqual([404, "{}"]);
    expect((await fetch(`${url}/hello`, { headers })).status).toBe(404);
  }
  expect(await Bun.file(join(guri.dir, "entered")).exists()).toBe(false);
  expect((await fetch(url)).status).toBe(200); // Render looks if it is on
});

test("where agents cannot be kept apart nothing runs, and the settings say why", async () => {
  render.refuse = "nono does not start: no Landlock";
  guri = turnOn(render);
  await expect(runs(guri, "touch it")).rejects.toThrow("no Landlock");
  expect(await machines()).toMatchObject([{ state: "failed", text: expect.stringContaining("no Landlock") }]);
  expect(await apart()).toBe("No, so nothing runs there");
  render.refuse = undefined;
  await expect(runs(guri, "true", ...HERE)).rejects.toThrow("Render cannot be used now: the agents could not be kept apart there");
  expect(render.services[0].seen.filter((one) => one === "POST run")).toHaveLength(1);
});

test("once it worked, an agent that cannot be kept apart does not run, and the others go on", async () => {
  guri = turnOn(render);
  guri.create("terminal/trip", "emilia");
  await runs(guri, "true");
  render.refuse = "nono does not start: no space left";
  const outside = join(guri.dir, "ran");
  await expect(runs(guri, `touch ${outside}`, "guri", "terminal/trip")).rejects.toThrow("no space left");
  await expect(guri.call("program/run", { command: ["touch", outside], seconds: 5, own: true }, { bot: "guri", person: "emilia", channel: guri.channelId("terminal/trip"), host: "render" })).rejects.toThrow("no space left");
  expect(await Bun.file(outside).exists()).toBe(false);
  expect(await apart()).toBe("Yes");
  render.refuse = undefined;
  expect(await runs(guri, "echo $WRAPPED", ...HERE)).toBe("1");
});

test("a nono that could not be downloaded is tried again with the next command", async () => {
  Object.assign(render, { refuse: "nono could not be downloaded", passing: true });
  guri = turnOn(render);
  await expect(runs(guri, "true")).rejects.toThrow("could not be downloaded");
  expect(await apart()).toBe("Not known yet");
  render.refuse = undefined;
  expect(await runs(guri, "echo hi")).toBe("hi");
});

test("the next gateway wakes the same service, which has lost its files", async () => {
  guri = turnOn(render);
  await runs(guri, "echo one > note");
  render.sleepNow(render.services[0]);
  render.lateMs = 200;
  openAgain();
  expect(await runs(guri, "ls; echo awake")).toBe("awake");
  expect(made()).toHaveLength(1);
});

test("a service whose answer was lost is found by its name, and one that was deleted is made again", async () => {
  guri = turnOn(render);
  render.fail = ({ method }) => method === "POST" && "lost";
  await expect(runs(guri, "true")).rejects.toThrow("Render");
  render.fail = () => undefined;
  expect(await runs(guri, "echo hi")).toBe("hi");
  expect(made()).toHaveLength(1);

  render.services[0].gone = true;
  openAgain();
  expect(await runs(guri, "echo hi")).toBe("hi");
  expect(made()).toHaveLength(2);
});

test("a stopped command ends, and one that takes too long too", async () => {
  guri = turnOn(render);
  await runs(guri, "true");
  const file = join(guri.dir, "late");
  const stopped = new AbortController();
  const running = runs(guri, `sleep 1; touch ${file}`, "guri", "terminal", "emilia", { signal: stopped.signal });
  await Bun.sleep(300);
  stopped.abort();
  await running.catch(() => {});
  await Bun.sleep(1_200);
  expect(await Bun.file(file).exists()).toBe(false);
  expect(render.services[0].seen).toContain("DELETE run");
  const who = { bot: "guri", person: "emilia", channel: guri.channelId("terminal") };
  expect(await guri.call("program/run", { command: ["sleep", "5"], seconds: 1 }, who)).toMatchObject({ stopped: 1 });
  expect(await guri.call("program/run", { command: ["sh", "-c", "cat; echo $A; echo no >&2; exit 3"], input: "in ", env: { A: "b" }, seconds: 5 }, who)).toEqual({ output: "in b\n", errors: "no\n", code: 3 });
});

test("what a person can solve is said in plain words", async () => {
  guri = turnOn(render);
  render.owners = ["tea-1", "tea-2"];
  await expect(runs(guri, "true")).rejects.toThrow("has to choose one in the settings");
  const choice = async () => (await guri.call("GET /render/settings", {}, { person: "emilia" })).options[1];
  expect(await choice()).toMatchObject({ type: "choice", value: "", choices: [{ value: "tea-1" }, { value: "tea-2" }] });
  await expect(guri.call("PATCH /render/settings", { workspace: "tea-3" }, { person: "emilia" })).rejects.toThrow("does not reach");
  await guri.call("PATCH /render/settings", { workspace: "tea-2" }, { person: "emilia" });
  expect(await choice()).toMatchObject({ value: "tea-2" });
  render.fail = () => ({ status: 401, message: "unauthorized" });
  expect(await choice()).toMatchObject({ type: "text", help: expect.stringContaining("rejected the API key") });
  await expect(runs(guri, "true")).rejects.toThrow("Render rejected the API key");
  render.fail = () => undefined;
  await runs(guri, "true");
  expect(made().at(-1).body.ownerId).toBe("tea-2");
  render.services[0].suspended = "suspended";
  openAgain();
  await expect(runs(guri, "true")).rejects.toThrow("750 hours");
});

test("the service of who loses their access is deleted, and an agent with an account of its own does not go there", async () => {
  guri = turnOn(render);
  guri.editPassword("ana", "a password", "emilia");
  await runs(guri, "echo private > note", "guri", "terminal", "ana");
  await runs(guri, "true");
  await guri.call("person/removed", { holder: guri.holderOf("ana") }, { person: "emilia" });
  expect(render.services.map(({ gone }) => Boolean(gone))).toEqual([true, false]);
  expect(Object.keys(saved().services)).toEqual(["emilia"]);
  expect((await machines()).map(({ person }) => person)).toEqual(["emilia"]);
  await expect(guri.call("program/run", { command: ["any"], seconds: 5, home: ["HOME"] }, { bot: "guri", person: "emilia", channel: guri.channelId("terminal") })).rejects.toThrow("does not fit");
});

test("starting from zero deletes the services, and says which ones stayed", async () => {
  guri = turnOn(render);
  const reset = () => guri.call("render/reset", {}, { person: "emilia" });
  await runs(guri, "true");
  await reset();
  expect(render.services[0].gone).toBe(true);
  expect(render.requests.at(-1)).toMatchObject({ method: "DELETE" });
  expect(saved().services).toEqual({});
  expect(await machines()).toEqual([]);
  await runs(guri, "true");
  render.fail = () => ({ status: 500 });
  const { name } = render.services[1].body;
  await expect(reset()).rejects.toThrow(`delete them in its dashboard: ${name}`);
  expect(saved().services).toEqual({});
  render.fail = () => undefined;
  expect(await runs(guri, "echo hi")).toBe("hi");
  expect(render.services).toHaveLength(3);
  // With the plugin off there is no key: they are forgotten and named.
  guri.config.plugins = {};
  guri.saveConfig(guri.config);
  guri.readPaths();
  await expect(reset()).rejects.toThrow(render.services[2].body.name);
  expect(saved().services).toEqual({});
  expect(render.services[2].gone).toBeUndefined();
});

test("without its setting the plugin does nothing, and without the key nobody can choose it", async () => {
  guri = createGuri();
  expect([...guri.paths.values()].filter(({ plugin }) => plugin === "render").map(({ path }) => path)).toEqual(["person/removed", "render/reset"]);
  close(guri);
  guri = turnOn(render);
  delete guri.keys["render-api-key"];
  await expect(runs(guri, "true", ...HERE)).rejects.toThrow("the Render API key is missing");
  expect(render.requests).toEqual([]);
});
