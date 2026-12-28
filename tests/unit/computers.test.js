/** A computer of a person, over the port of a gateway, with the program of tests/containers.js. It never runs a real container. */
import { expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, rmSync } from "node:fs";
import { connect as dial, createServer } from "node:net";
import { join } from "node:path";
import { startWork } from "../../src/gateway.js";
import { RELEASE } from "../../src/nono.js";
import { at, runs } from "../boat.js";
import { openContainers } from "../containers.js";
import { newFolder } from "../folders.js";
import { openNono } from "../nono.js";
import { close, createGateway, provider, say, settle, until } from "../setup.js";

function openGateway() {
  const guri = createGateway();
  guri.config.plugins = { computers: {} };
  guri.saveConfig(guri.config);
  guri.readPaths();
  return guri;
}

function end(guri) {
  guri.close();
  close(guri);
}

const codeOf = async (guri, person = "emilia") => (await guri.call("POST /computers/codes", {}, { person })).code;
const mine = async (guri, person = "emilia") => (await guri.call("GET /settings", {}, { person })).sections.find(({ name }) => name === "machines").groups.flatMap(({ options }) => options).find(({ type }) => type === "map")?.around.flatMap(({ title, state, options }) => options.filter(({ name }) => name.endsWith(".remove")).map(({ change }) => ({ name: change.input.computer, title, help: state.split(" · ")[0].split(" since ")[0] }))) ?? [];
const helps = async (guri, person) => (await mine(guri, person)).map(({ help }) => help).join();

/** What `guri join` does. `folder` is its ~/.guri, and `asked` counts the times that it asked for a code. */
async function connect(guri, code, { there = openContainers(), folder = newFolder(), unix, idle_seconds, person } = {}) {
  const computer = { there, folder, asked: 0, said: [] };
  const { openComputer } = await guri.plugins.load("containers");
  computer.stop = await openComputer({
    url: guri.url, unix, settings: { program: there.program, ...(idle_seconds && { idle_seconds }) }, plugins: { own: join(folder, "plugins") }, print: (text) => computer.said.push(text),
    openTerminal: () => ({ ask: async () => { computer.asked++; return code; }, close() {} }),
  });
  await until(async () => await helps(guri, person) === "Connected");
  return computer;
}

const tokenOf = ({ folder }) => {
  const [of] = readdirSync(join(folder, "computer"));
  return join(folder, "computer", of, "token.json");
};

test("a code adds a computer once, only for who asked for it, and it needs https", async () => {
  const guri = openGateway();
  const code = await codeOf(guri);
  const { openComputer } = await guri.plugins.load("containers");
  await expect(openComputer({ url: "http://guri.example.com", plugins: { own: newFolder() } })).rejects.toThrow("https");
  const computer = await connect(guri, code);
  await expect(guri.call("POST /computers", { code, name: "other" })).rejects.toThrow("that code is not valid");
  expect(guri.hosts.of("emilia").map(({ name }) => name)).toContain("computer");
  expect(guri.hosts.of("ana").map(({ name }) => name)).not.toContain("computer");
  expect(() => guri.hosts.check("computer", "ana")).toThrow("ana has nothing in My computer");
  expect(await mine(guri, "ana")).toEqual([]);
  const { token } = JSON.parse(readFileSync(tokenOf(computer), "utf8"));
  expect(statSync(tokenOf(computer)).mode & 0o777).toBe(0o600);
  expect(readFileSync(join(guri.dir, "computers.json"), "utf8")).not.toContain(token);

  const [{ name: id }] = await mine(guri);
  await expect(guri.call("DELETE /computers/:computer", { computer: id }, { person: "ana" })).rejects.toThrow("you do not have that computer");
  await guri.call("DELETE /computers/:computer", { computer: id }, { person: "emilia" });
  await until(() => computer.said.some((text) => text.includes("was disconnected")));
  await expect(guri.call("POST /computers/results", { token, events: [], machines: [] })).rejects.toThrow("this computer was disconnected");
  expect(guri.hosts.of("emilia").map(({ name }) => name)).not.toContain("computer");
  computer.stop();
  end(guri);
});

test("wrong codes do not end the one that there is, and what a computer says of its containers is checked", async () => {
  const guri = openGateway();
  const code = await codeOf(guri);
  for (let i = 0; i < 10; i++) await expect(guri.call("POST /computers", { code: "00000-00000", name: "x" })).rejects.toThrow("not valid");
  const { token } = await guri.call("POST /computers", { code, name: "x" });
  const good = { bot: "guri", channel: 1, person: "emilia", state: "on", at: 1 };
  for (const machines of [undefined, null, "on", {}, [null], ["on"], [good, { ...good, bot: undefined }], [{ ...good, channel: null }], [{ ...good, text: {} }]]) {
    await expect(guri.call("POST /computers/results", { token, events: [], machines })).rejects.toThrow("machines has to be a list");
    await expect(guri.call("POST /computers/stream", { token, open: "a", jobs: [], machines })).rejects.toThrow("machines has to be a list");
  }
  await guri.call("POST /computers/results", { token, events: [], machines: [{ ...good, until: 1 }] });
  await until(() => guri.machines.length);
  expect(guri.machines[0].until).toBeUndefined(); // a time that passed, of a computer that is away
  await until(() => guri.machines.some(({ host, state }) => host === "computer" && state === "on"));
  end(guri);
});

test("an answer that is too big for the gateway in bytes fails alone, and what comes after it arrives", async () => {
  const guri = openGateway();
  const computer = await connect(guri, await codeOf(guri));
  const command = ["/bin/bash", "-c", "yes € | tr -d '\\n' | head -c 18000000"]; // 6 million characters
  await expect(guri.call("program/run", { command, seconds: 20, maxChars: 7_000_000 }, at(guri))).rejects.toThrow("it said more at once than the gateway takes");
  expect(await runs(guri, "echo hello")).toBe("hello");
  computer.stop();
  end(guri);
}, 20_000);

test("the commands and the whole turns of who added it run there, in the container of each agent", async () => {
  const guri = openGateway();
  const computer = await connect(guri, await codeOf(guri));
  expect(await runs(guri, "echo kept > note; cat note")).toBe("kept");
  const [made] = computer.there.calls("run");
  expect(made).toEqual(expect.arrayContaining(["node:24", "agent=guri", "person=emilia"]));
  await expect(runs(guri, "true", "guri", "terminal", "ana")).rejects.toThrow();
  await until(() => guri.machines.some(({ host, state }) => host === "computer" && state === "on"));

  provider.answers = [[["bash", { command: "cat note" }]], "done"];
  expect(await say(guri, "@guri read it")).toBe("done");
  expect(provider.requests.at(-1).messages.at(-1).content[0].content).toBe("kept");
  expect(computer.there.calls("exec").filter((call) => call.join().includes("in-machine.js"))).toHaveLength(1);

  const late = `sleep 73.${process.pid}`;
  const running = () => Bun.spawnSync(["pgrep", "-f", late]).stdout.toString();
  provider.answers = [[["bash", { command: late }]]];
  const said = say(guri, "@guri run it");
  await until(running);
  await guri.call("DELETE /channels/:channel/turn", { channel: "terminal" }, { person: "emilia" });
  expect(await said).toBe("emilia stopped guri.");
  await until(() => !running());
  computer.stop();
  end(guri);
}, 20_000);

test("the same computer has other containers for who gets the name of a person who was removed", async () => {
  const guri = openGateway();
  const hers = (command) => runs(guri, command, "guri", "terminal", "ana");
  guri.editPassword("ana", "a password", "emilia");
  const before = await connect(guri, await codeOf(guri, "ana"), { person: "ana" });
  await hers("echo private > note");
  await guri.call("DELETE /agents/:name/password", { name: "ana" }, { person: "emilia" });
  await until(() => before.said.some((text) => text.includes("was disconnected")));
  before.stop();
  guri.editPassword("ana", "another password", "emilia");
  const after = await connect(guri, await codeOf(guri, "ana"), { ...before, person: "ana" });
  expect(await hers("ls")).toBe("(no output)");
  expect(before.there.calls("run")).toHaveLength(2);
  after.stop();
  end(guri);
}, 20_000);

/** A socket between a computer and the gateway, with `cut()` for its connections, and `hold(true)` until `hold(false)`. */
async function openCable(guri) {
  const path = join(newFolder(), "cable");
  const ends = new Set();
  let isCut = false;
  const server = createServer((near) => {
    if (isCut) return near.destroy();
    const far = dial(Number(new URL(guri.url).port), "127.0.0.1");
    for (const [from, to] of [[near, far], [far, near]]) {
      ends.add(from);
      from.on("error", () => {}).on("close", () => to.destroy()).pipe(to);
    }
  });
  await new Promise((done) => server.listen(path, done));
  const cut = () => ends.forEach((end) => end.destroy());
  return { path, cut, hold: (on) => { isCut = on; if (on) cut(); }, close: () => server.close() };
}

test("when the connection is cut a command goes on, runs once, and what it said arrives", async () => {
  const guri = openGateway();
  const cable = await openCable(guri);
  const computer = await connect(guri, await codeOf(guri), { unix: cable.path });
  const ran = runs(guri, "echo x >> times; sleep 1; cat times");
  await until(() => computer.there.boxes().some((box) => existsSync(join(computer.there.root, "boxes", box, "home", "workspace", "times"))), "it runs", 10_000);
  cable.cut();
  await until(async () => await helps(guri) === "Away");
  expect(await ran).toBe("x");
  await until(() => computer.said.at(-1).startsWith("Connected")); // what it said can arrive before
  computer.stop();
  cable.close();
  end(guri);
}, 20_000);

test("what a computer says while the gateway takes the thing before arrives too", async () => {
  const guri = openGateway();
  const { openComputer } = await guri.plugins.load("containers");
  const there = openContainers();
  const arrived = [];
  let give;
  const order = (job) => give.enqueue(`data: ${JSON.stringify({ job, program: { command: ["true"], seconds: 5 }, bot: "guri", channel: 1, person: "emilia" })}\n\n`);
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/computers") return Response.json({ token: "x" });
    if (pathname === "/computers/stream") return new Response(new ReadableStream({ start(to) { give = to; order("first"); } }));
    const { events } = await request.json();
    arrived.push(...events.map(({ job }) => job));
    if (events.some(({ job }) => job === "first")) {
      order("second");
      await until(() => there.calls("exec").length === 2);
      await Bun.sleep(1_000); // it ends, and says it
    }
    return Response.json({ unknown: [] });
  } });
  const stop = await openComputer({ url: server.url.origin, settings: { program: there.program }, plugins: { own: join(newFolder(), "plugins") }, print() {}, openTerminal: () => ({ ask: async () => "code", close() {} }) });
  await until(() => arrived.includes("second"), () => `only ${arrived} arrived`, 8_000);
  expect(arrived).toEqual(["first", "second"]);
  stop();
  server.stop(true);
  end(guri);
}, 20_000);

test("what is asked for while a computer is away waits for it, and it comes back without a code", async () => {
  const guri = openGateway();
  const computer = await connect(guri, await codeOf(guri));
  expect(await runs(guri, "echo kept > note")).toBe("(no output)");
  await until(async () => JSON.stringify(await guri.call("GET /settings", {}, { person: "emilia" })).includes("@guri in"), "it is under the computer");
  computer.stop();
  await until(async () => await helps(guri) === "Away");
  expect(guri.hosts.usual("emilia")).toBe("computer");
  const ran = runs(guri, "cat note");
  const again = await connect(guri, "none", computer);
  expect(await ran).toBe("kept");
  expect(again.asked).toBe(0);
  again.stop();
  end(guri);
}, 20_000);

test("a turn goes on in the computer while the gateway is closed", async () => {
  const guri = openGateway();
  const computer = await connect(guri, await codeOf(guri));
  await runs(guri, "true");
  await until(() => guri.machines.some(({ state }) => state === "on"));
  provider.answers = [[["bash", { command: "echo x >> times; sleep 1.5; cat times" }]]];
  guri.send("@guri run it", { channel: guri.channelId("terminal"), author: "emilia" });
  await until(() => existsSync(join(computer.there.root, "boxes", computer.there.boxes()[0], "home", "workspace", "times")));
  await guri.stop();
  end(guri);
  await guri.plugins.forget();

  const other = createGateway(guri.dir, new URL(guri.url).port);
  provider.answers = ["done"];
  await startWork(other); // before the computer is back
  await until(() => provider.requests.at(-1)?.messages.at(-1).content[0]?.content === "x", "it went on", 8_000);
  await settle(other);
  expect(other.find("m.content ->> '$.text' IS NOT NULL").at(-1).content.text).toBe("done");
  expect(provider.requests.at(-1).messages.at(-1).content[0].content).toBe("x");
  computer.stop();
  end(other);
}, 30_000);

test("a turn that somebody stops while the computer is away ends there when it is back", async () => {
  const guri = openGateway();
  const cable = await openCable(guri);
  const computer = await connect(guri, await codeOf(guri), { unix: cable.path, idle_seconds: 0.5 });
  const late = `sleep 74.${process.pid}`;
  const running = () => Bun.spawnSync(["pgrep", "-f", late]).stdout.toString();
  provider.answers = [[["bash", { command: late }]]];
  const wakes = runs(guri, "sleep 1");
  await until(() => guri.machines.some(({ state }) => state === "on"), "it is on", 10_000);
  const said = say(guri, "@guri run it");
  await wakes;
  await until(running, "it runs", 10_000);
  cable.hold(true);
  await until(async () => await helps(guri) === "Away");
  await guri.call("DELETE /channels/:channel/turn", { channel: "terminal" }, { person: "emilia" });
  expect(await said).toBe("emilia stopped guri.");
  expect(running()).not.toBe("");
  cable.hold(false);
  await until(() => !running(), "it ended", 8_000);
  await until(() => !computer.there.isOn(computer.there.boxes()[0]), "it sleeps", 8_000);
  computer.stop();
  cable.close();
  end(guri);
}, 30_000);

test("the gateway keeps that nono worked in a computer, and then a turn there does not go on without it", async () => {
  const nono = openNono();
  const included = { ...RELEASE };
  Object.assign(RELEASE, nono.release);
  const guri = openGateway();
  let computer;
  try {
    computer = await connect(guri, await codeOf(guri));
    guri.config.defaults.host = "computer";
    guri.saveConfig(guri.config);
    provider.answers = [[["bash", { command: "true" }]], "done"];
    expect(await say(guri, "@guri run it")).toBe("done");
    expect(Object.values(JSON.parse(readFileSync(join(guri.dir, "computers.json"), "utf8")).computers)).toMatchObject([{ nono: [expect.stringMatching(/^guri\//)] }]);
    nono.break();
    provider.answers = ["not this"];
    expect(await say(guri, "@guri again")).toContain("could not finish: nono ran in this machine before");
  } finally {
    Object.assign(RELEASE, included);
    nono.close();
    computer?.stop();
    end(guri);
  }
}, 30_000);

test("a container that was made again in a computer is one where nono did not run", async () => {
  const nono = openNono();
  const included = { ...RELEASE };
  Object.assign(RELEASE, nono.release);
  const guri = openGateway();
  let computer;
  try {
    computer = await connect(guri, await codeOf(guri));
    guri.config.defaults.host = "computer";
    guri.saveConfig(guri.config);
    provider.answers = [[["bash", { command: "true" }]], "done"];
    expect(await say(guri, "@guri run it")).toBe("done");
    const [name] = computer.there.boxes();
    rmSync(join(computer.there.root, "boxes", name), { recursive: true });
    nono.break();
    provider.answers = [[["bash", { command: "true" }]], "done in the new one"];
    expect(await say(guri, "@guri again")).toBe("done in the new one");
    await until(() => guri.machines.some(({ text }) => text?.includes("The keys are not hidden")), "it is said", 15_000);
    rmSync(join(computer.there.root, "boxes", name), { recursive: true });
    nono.break(false);
    provider.answers = [[["bash", { command: "true" }]], "done again"];
    expect(await say(guri, "@guri once more")).toBe("done again");
    await until(() => !guri.machines.some(({ text }) => text?.includes("The keys are not hidden")), "it is not said of the new one", 15_000);
  } finally {
    Object.assign(RELEASE, included);
    nono.close();
    computer?.stop();
    end(guri);
  }
}, 60_000);

test("what a turn in a computer says of its container is shown while it is on", async () => {
  const nono = openNono({ broken: true });
  const included = { ...RELEASE };
  Object.assign(RELEASE, nono.release);
  const guri = openGateway();
  let computer;
  try {
    computer = await connect(guri, await codeOf(guri));
    guri.config.defaults.host = "computer";
    guri.saveConfig(guri.config);
    provider.answers = [[["bash", { command: "true" }]], "done"];
    expect(await say(guri, "@guri run it")).toBe("done");
    await until(() => guri.machines.some(({ text }) => text?.startsWith("The keys are not hidden from the agents here")), "it is said", 15_000);
  } finally {
    Object.assign(RELEASE, included);
    nono.close();
    computer?.stop();
    end(guri);
  }
}, 30_000);

test("guri join asks for the code in the terminal, and uses its own config.json", async () => {
  const guri = openGateway();
  const there = openContainers();
  const folder = newFolder();
  writeFileSync(join(folder, "config.json"), JSON.stringify({ plugins: { join: { program: there.program } } }));
  const program = Bun.spawn([process.execPath, join(import.meta.dir, "../../src/main.js"), "join", guri.url, "--dir", folder], { stdin: new Blob([`${await codeOf(guri)}\n`]), stdout: "pipe", stderr: "inherit" });
  await until(async () => await helps(guri) === "Connected", "it is there", 8_000);
  expect(await runs(guri, "echo hello")).toBe("hello");
  expect(there.boxes()).toHaveLength(1);
  program.kill();
  await until(async () => await helps(guri) === "Away");
  end(guri);
}, 20_000);

test("turning the plugin off and on brings back only what there was", async () => {
  const guri = openGateway();
  const own = () => JSON.parse(readFileSync(join(guri.dir, "config.json"), "utf8")).plugins;
  for (const on of [false, true]) await guri.call("PUT /plugins/:name", { name: "containers", on }, { person: "emilia" });
  expect(own()).toEqual({ computers: {} });
  end(guri);
});
