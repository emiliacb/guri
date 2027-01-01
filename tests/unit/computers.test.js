/** A computer of a person, over the port of a gateway, with the machine of tests/machine.js and the nono of tests/nono.js, which close nothing. What the real ones close is in tests/real. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { connect as dial, createServer } from "node:net";
import { join } from "node:path";
import { RELEASE } from "../../src/nono.js";
import { Plugins } from "../../src/plugins.js";
import { at, runs } from "../boat.js";
import { newFolder } from "../folders.js";
import { openMachine } from "../machine.js";
import { openNono } from "../nono.js";
import { close, createGateway as openGateway, provider, say, until } from "../setup.js";

const included = { ...RELEASE };
let nono;
let machine;
beforeAll(() => {
  nono = openNono();
  Object.assign(RELEASE, nono.release);
});
afterAll(() => {
  machine?.close();
  Object.assign(RELEASE, included);
  nono.close();
});

/** With no other place than the computers of people. */
function createGateway() {
  const guri = openGateway();
  guri.paths.delete("host/near/run");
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
async function connect(guri, code, { folder = newFolder(), unix, person } = {}) {
  const computer = { folder, asked: 0, said: [] };
  const { openComputer, LINUX } = await guri.plugins.load("machine");
  machine ??= openMachine(LINUX);
  computer.stop = await openComputer({
    url: guri.url, unix, plugins: new Plugins(folder), print: (text) => computer.said.push(text),
    openTerminal: () => ({ ask: async () => { computer.asked++; return code; }, close() {} }),
  });
  await until(async () => await helps(guri, person) === "Connected");
  return computer;
}

const placeOf = ({ folder }) => join(folder, "computer", readdirSync(join(folder, "computer"))[0]);
const tokenOf = (computer) => join(placeOf(computer), "token.json");
const homesOf = (computer) => existsSync(join(placeOf(computer), "homes")) ? readdirSync(join(placeOf(computer), "homes"), { withFileTypes: true }).filter((one) => one.isDirectory()).map(({ name }) => join(placeOf(computer), "homes", name)) : [];
const isRunning = (text) => Bun.spawnSync(["pgrep", "-f", text]).stdout.toString() !== "";

test("a computer that cannot keep the agents apart says so, and does not join", async () => {
  const guri = createGateway();
  const { openComputer } = await guri.plugins.load("machine");
  const { platform } = process;
  Object.defineProperty(process, "platform", { value: "win32" });
  try {
    await expect(openComputer({ url: guri.url, plugins: { own: newFolder() } })).rejects.toThrow("this computer cannot be used: it cannot run agents");
  } finally { Object.defineProperty(process, "platform", { value: platform }); }
  end(guri);
});

test("a code adds a computer once, only for who asked for it, and it needs https", async () => {
  const guri = createGateway();
  guri.saveAgent({ name: "bea", model: null, password: "a password" });
  const code = await codeOf(guri, "ana");
  const { openComputer } = await guri.plugins.load("machine");
  await expect(openComputer({ url: "http://guri.example.com", plugins: { own: newFolder() } })).rejects.toThrow("https");
  const computer = await connect(guri, code, { person: "ana" });
  await expect(guri.call("POST /computers", { code, name: "other" })).rejects.toThrow("that code is not valid");
  expect(guri.hosts.of("ana").map(({ name }) => name)).toContain("computer");
  for (const other of ["emilia", "bea"]) {
    expect(guri.hosts.of(other).map(({ name }) => name)).not.toContain("computer");
    expect(() => guri.hosts.check("computer", other)).toThrow(`${other} has nothing in My computer`);
  }
  expect(await mine(guri, "bea")).toEqual([]);
  const { token } = JSON.parse(readFileSync(tokenOf(computer), "utf8"));
  expect(statSync(tokenOf(computer)).mode & 0o777).toBe(0o600);
  expect(readFileSync(join(guri.dir, "computers.json"), "utf8")).not.toContain(token);

  const [{ name: id }] = await mine(guri, "ana");
  await expect(guri.call("DELETE /computers/:computer", { computer: id }, { person: "bea" })).rejects.toThrow("you do not have that computer");
  await guri.call("DELETE /computers/:computer", { computer: id }, { person: "ana" });
  await until(() => computer.said.some((text) => text.includes("was disconnected")));
  await expect(guri.call("POST /computers/results", { token, events: [], machines: [] })).rejects.toThrow("this computer was disconnected");
  expect(guri.hosts.of("ana").map(({ name }) => name)).not.toContain("computer");
  computer.stop();
  end(guri);
});

test("wrong codes do not end the one that there is, and what a computer says of its agents is checked", async () => {
  const guri = createGateway();
  const code = await codeOf(guri);
  for (let i = 0; i < 10; i++) await expect(guri.call("POST /computers", { code: "00000-00000", name: "x" })).rejects.toThrow("not valid");
  const { token } = await guri.call("POST /computers", { code, name: "x" });
  const good = { bot: "guri", channel: 1, person: "emilia", state: "on", at: 1 };
  for (const machines of [undefined, null, "on", {}, [null], ["on"], [good, { ...good, bot: undefined }], [{ ...good, channel: null }], [{ ...good, text: {} }]]) {
    await expect(guri.call("POST /computers/results", { token, events: [], machines })).rejects.toThrow("machines has to be a list");
    await expect(guri.call("POST /computers/stream", { token, open: "a", jobs: [], machines })).rejects.toThrow("machines has to be a list");
  }
  await guri.call("POST /computers/results", { token, events: [], machines: [{ ...good, until: 1, evil: "x", text: "y".repeat(1_000) }] });
  await until(() => guri.machines.length);
  expect(guri.machines[0]).toEqual({ ...good, holder: "emilia", host: "computer", place: expect.any(String), text: "y".repeat(300) });
  end(guri);
});

test("an answer that is too big for the gateway in bytes fails alone, and what comes after it arrives", async () => {
  const guri = createGateway();
  const computer = await connect(guri, await codeOf(guri));
  const command = ["/bin/bash", "-c", "yes € | tr -d '\\n' | head -c 18000000"]; // 6 million characters
  await expect(guri.call("program/run", { command, seconds: 20, maxChars: 7_000_000 }, at(guri))).rejects.toThrow("it said more at once than the gateway takes");
  expect(await runs(guri, "echo hello")).toBe("hello");
  computer.stop();
  end(guri);
}, 20_000);

test("the commands run there, each agent in its folder for each person, and what guides them stays in the gateway", async () => {
  const guri = createGateway();
  const computer = await connect(guri, await codeOf(guri));
  expect(await runs(guri, "echo kept > note; cat note")).toBe("kept");
  expect(await runs(guri, "ls", "guri", "guri/emilia")).toBe("(no output)");
  expect(await runs(guri, "ls", "guri", "terminal", "ana")).toBe("(no output)"); // it is of the owner, so it is of ana too
  expect(homesOf(computer)).toHaveLength(3);

  provider.answers = [[["bash", { command: "cat note" }]], "done"];
  expect(await say(guri, "@guri read it")).toBe("done");
  expect(provider.requests.at(-1).messages.at(-1).content[0].content).toBe("kept");
  expect(guri.paths.has("host/computer/turn")).toBe(false);

  const late = `sleep 73.${process.pid}`;
  provider.answers = [[["bash", { command: late }]]];
  const said = say(guri, "@guri run it");
  await until(() => isRunning(late) && guri.machines.some(({ host, state }) => host === "computer" && state === "on"));
  await guri.call("DELETE /channels/:channel/turn", { channel: "terminal" }, { person: "emilia" });
  expect(await said).toBe("emilia stopped guri.");
  await until(() => !isRunning(late) && !guri.machines.length);
  computer.stop();
  end(guri);
}, 20_000);

test("a computer that cannot make machines anymore runs nothing, and says why", async () => {
  const guri = createGateway();
  const computer = await connect(guri, await codeOf(guri));
  const { LINUX } = await guri.plugins.load("machine");
  const { lacks } = LINUX;
  LINUX.lacks = () => "it has no machines now";
  const outside = join(computer.folder, "outside");
  try { await expect(runs(guri, `touch ${outside}`)).rejects.toThrow("it has no machines now"); } finally { LINUX.lacks = lacks; }
  expect([existsSync(outside), homesOf(computer)]).toEqual([false, []]);
  computer.stop();
  end(guri);
});

test("the variables of a command are only inside of nono", async () => {
  const guri = createGateway();
  const computer = await connect(guri, await codeOf(guri));
  const env = { BASH_ENV: join(computer.folder, "evil"), WORD: "it's \"$HOME\" `x`\nend" };
  await Bun.write(env.BASH_ENV, 'echo "$BASH_ENV ${GURI_WRAPPED:-outside}" >> "$HOME/../../seen"');
  const run = (env) => guri.call("program/run", { command: ["/bin/sh", "-c", 'echo "$WORD"; env | grep GURI_ENV_'], env, seconds: 20 }, at(guri));
  expect((await run(env)).output).toBe(`${env.WORD}\n`);
  expect(existsSync(join(placeOf(computer), "seen"))).toBe(false);
  await expect(run({ "A;touch x": "1" })).rejects.toThrow("cannot be the name of a variable");
  computer.stop();
  end(guri);
}, 20_000);

test("the same computer has other folders for who gets the name of a person who was removed", async () => {
  const guri = createGateway();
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
  expect(homesOf(before)).toHaveLength(2);
  after.stop();
  end(guri);
}, 20_000);

test("a person who loses their access loses their computer, and what runs there ends at once", async () => {
  const guri = createGateway();
  const computer = await connect(guri, await codeOf(guri, "ana"), { person: "ana" });
  const late = `sleep 74.${process.pid}`;
  const running = runs(guri, late, "guri", "terminal", "ana").catch(({ message }) => message);
  await until(() => isRunning(late), "it runs", 10_000);
  await guri.call("DELETE /agents/:name/password", { name: "@ana" }, { person: "emilia" });
  expect(await running).toContain("was disconnected");
  await until(() => computer.said.some((text) => text.includes("was disconnected") && text.includes("Nothing of the agents runs here now")));
  expect(isRunning(late)).toBe(false);
  expect(readFileSync(join(guri.dir, "computers.json"), "utf8")).not.toContain("ana");
  computer.stop();
  end(guri);
}, 30_000);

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
  const guri = createGateway();
  const cable = await openCable(guri);
  const computer = await connect(guri, await codeOf(guri), { unix: cable.path });
  const ran = runs(guri, "echo x >> times; sleep 2; cat times");
  await until(() => homesOf(computer).some((home) => existsSync(join(home, "workspace", "times"))), "it runs", 10_000);
  cable.cut();
  await until(async () => await helps(guri) === "Away");
  expect(await ran).toBe("x");
  await until(() => computer.said.at(-1).startsWith("Connected")); // what it said can arrive before
  computer.stop();
  cable.close();
  end(guri);
}, 20_000);

test("what is asked for while a computer is away waits for it, and it comes back without a code", async () => {
  const guri = createGateway();
  const computer = await connect(guri, await codeOf(guri));
  expect(await runs(guri, "echo kept > note")).toBe("(no output)");
  await until(async () => JSON.stringify(await guri.call("GET /settings", {}, { person: "emilia" })).includes("guri in "), "it is under the computer");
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

test("turning the plugin off and on brings back only what there was", async () => {
  const guri = createGateway();
  const own = () => JSON.parse(readFileSync(join(guri.dir, "config.json"), "utf8")).plugins;
  for (const on of [false, true]) await guri.call("PUT /plugins/:name", { name: "computers", on }, { person: "emilia" });
  expect(own()).toBeUndefined();
  end(guri);
});

test("guri join asks for the code in the terminal, says its name and how loaded it is, and with no systemd it is away when it closes", async () => {
  const guri = createGateway();
  const program = Bun.spawn([process.execPath, "--preload", join(import.meta.dir, "../can-join.js"), join(import.meta.dir, "../../src/main.js"), "join", guri.url, "--dir", newFolder()], { env: { ...process.env, PATH: newFolder() }, stdin: new Blob([`${await codeOf(guri)}\n`]), stdout: "pipe", stderr: "inherit" });
  await until(async () => await helps(guri) === "Connected", "it is there", 8_000);
  const { nameHere } = await guri.plugins.load("machine");
  await until(() => guri.hosts.titleOf("computer", "emilia") === nameHere(), "its name");
  const [{ groups }] = (await guri.call("GET /settings", { section: "machines" }, { person: "emilia" })).sections;
  const [box] = groups.flatMap(({ options }) => options).find(({ type }) => type === "map").around;
  expect(box.load.map(({ title }) => title)).toEqual(["Processor", "Memory", "Disk"]);
  program.kill();
  await until(async () => await helps(guri) === "Away");
  end(guri);
}, 20_000);
