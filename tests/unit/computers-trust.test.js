/** What a computer cannot do: stay when its person loses their access, be trusted with what it says, or run for another person. */
import { expect, setSystemTime, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { connect as connectTo } from "../../src/client.js";
import { openContainers } from "../containers.js";
import { newFolder } from "../folders.js";
import { PASSWORD, client, close, createGateway, until } from "../setup.js";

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

const codeOf = async (guri, person) => (await guri.call("POST /computers/codes", {}, { person })).code;
const listed = async (guri, person) => (await guri.call("GET /settings", {}, { person })).sections.find(({ name }) => name === "machines").groups.flatMap(({ options }) => options).find(({ type }) => type === "map")?.around.flatMap(({ title, state, options }) => options.filter(({ name }) => name.endsWith(".remove")).map(({ change }) => ({ name: change.input.computer, title, help: state.split(" · ")[0].split(" since ")[0] }))) ?? [];
const who = (guri, person, bot = "guri") => ({ bot, person, channel: guri.channelId("terminal"), wrote: true });
const post = (guri, path, body) => fetch(`${guri.url}${path}`, { method: "POST", body: JSON.stringify(body) });

/** What `guri join` does for a person, with a program that never runs a real container. */
async function connect(guri, person) {
  const code = await codeOf(guri, person);
  const computer = { there: openContainers(), folder: newFolder(), said: [] };
  const { openComputer } = await guri.plugins.load("containers");
  computer.stop = await openComputer({
    url: guri.url, settings: { program: computer.there.program }, plugins: { own: join(computer.folder, "plugins") }, print: (text) => computer.said.push(text),
    openTerminal: () => ({ ask: async () => code, close() {} }),
  });
  await until(async () => (await listed(guri, person))[0]?.help === "Connected");
  const [of] = readdirSync(join(computer.folder, "computer"));
  computer.token = JSON.parse(readFileSync(join(computer.folder, "computer", of, "token.json"), "utf8")).token;
  return computer;
}

/** A computer that says what the test wants. */
async function fake(guri, person) {
  const { token } = await (await post(guri, "/computers", { code: await codeOf(guri, person), name: "fake" })).json();
  const stream = await post(guri, "/computers/stream", { token, open: "a", jobs: [], machines: [] });
  const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  async function order() {
    for (;;) {
      const found = text.match(/^data: (.*)\n\n/m);
      if (found) {
        text = text.slice(found.index + found[0].length);
        return JSON.parse(found[1]);
      }
      text += (await reader.read()).value;
    }
  }
  const say = async (events) => (await post(guri, "/computers/results", { token, events, machines: [] })).status;
  return { token, order, say, close: () => reader.cancel() };
}

const refused = async (guri, token) => [
  (await post(guri, "/computers/results", { token, events: [], machines: [] })).status,
  (await post(guri, "/computers/stream", { token, open: "b", jobs: [], machines: [] })).status,
];

test("a person who loses their access loses their computer, and what runs there fails at once", async () => {
  const guri = openGateway();
  const computer = await connect(guri, "ana");
  const code = await codeOf(guri, "ana");
  const late = `sleep 74.${process.pid}`;
  const running = guri.call("program/run", { command: ["/bin/bash", "-c", late], seconds: 60 }, who(guri, "ana")).catch(({ message }) => message);
  await until(() => Bun.spawnSync(["pgrep", "-f", late]).stdout.toString(), "it runs", 10_000);

  await guri.call("DELETE /agents/:name/password", { name: "@ana" }, { person: "emilia" });
  expect(await running).toContain("was disconnected");
  expect(await refused(guri, computer.token)).toEqual([401, 401]);
  expect(readFileSync(join(guri.dir, "computers.json"), "utf8")).not.toContain("ana");
  await expect(guri.call("POST /computers", { code, name: "again" })).rejects.toThrow("not valid");
  await until(() => computer.said.some((text) => text.includes("was disconnected") && text.includes("are turned off")));
  expect(computer.there.boxes().map((box) => computer.there.isOn(box))).toEqual([false]);
  computer.stop();
  Bun.spawnSync(["pkill", "-f", late]);
  end(guri);
}, 30_000);

test("without access a token is worth nothing, also if the plugin was not told", async () => {
  const guri = openGateway();
  const computer = await fake(guri, "ana");
  expect(await computer.say([])).toBe(200);
  guri.sessions.remove("ana", "emilia");
  expect(await refused(guri, computer.token)).toEqual([401, 401]);
  await computer.close();
  end(guri);
});

/** A new password for a person, with an invitation. `told` is false as when the plugin was off and nothing told it. */
async function invite(guri, name, told) {
  const { code } = guri.sessions.invite(name);
  const given = { name, password: "another password", code };
  await (told ? guri.call("PUT /agents/:name/password", given, {}) : guri.sessions.setPassword(name, given, {}));
}

test("access given again does not bring back a computer, also when nothing told of its end", async () => {
  const guri = openGateway();
  const computer = await fake(guri, "ana");
  await Bun.sleep(5);
  guri.sessions.remove("ana", "emilia");
  await invite(guri, "ana", false);
  expect(await refused(guri, computer.token)).toEqual([401, 401]);
  expect(await listed(guri, "ana")).toEqual([]);
  await computer.close();
  end(guri);
});

test("a new password disconnects the computers of that person, at once or when they come", async () => {
  const guri = openGateway();
  const [mine, hers] = [await fake(guri, "emilia"), await fake(guri, "ana")];
  await Bun.sleep(5);
  await invite(guri, "ana", true);
  expect(await listed(guri, "ana")).toEqual([]);
  expect(await refused(guri, hers.token)).toEqual([401, 401]);

  // Changed by its person, with nothing that tells the plugin.
  await guri.sessions.setPassword("emilia", { password: "another password", old: PASSWORD }, { person: "emilia" });
  expect(await refused(guri, mine.token)).toEqual([401, 401]);
  const again = await fake(guri, "emilia");
  expect(await again.say([])).toBe(200);
  await Promise.all([mine.close(), hers.close(), again.close()]);
  end(guri);
});

test("a gateway that is not reached says why", async () => {
  await expect(connectTo({ url: "http://127.0.0.1:1" }).call("GET /health")).rejects.toThrow("could not reach the gateway at http://127.0.0.1:1: ");
});

test("the program of guri join says how loaded its computer is", async () => {
  const guri = openGateway();
  const computer = await connect(guri, "emilia");
  const [{ groups }] = (await guri.call("GET /settings", { section: "machines" }, { person: "emilia" })).sections;
  const [box] = groups.flatMap(({ options }) => options).find(({ type }) => type === "map").around;
  expect(box.load.map(({ title }) => title)).toEqual(["Processor", "Memory", "Disk"]);
  computer.stop();
  end(guri);
});

test("starting from zero ends the computers of the other people", async () => {
  const guri = openGateway();
  const [mine, hers] = [await fake(guri, "emilia"), await fake(guri, "ana")];
  await guri.call("computers/reset", { owner: "emilia" });
  expect(await refused(guri, hers.token)).toEqual([401, 401]);
  expect(await mine.say([])).toBe(200);
  expect((await listed(guri, "emilia")).map(({ title }) => title)).toEqual(["fake"]);
  // The page of the settings with the computers takes the ones of this plugin too.
  expect(JSON.stringify(await guri.call("GET /settings", {}, { person: "emilia" }))).toContain("My computer");
  await Promise.all([mine.close(), hers.close()]);
  end(guri);
});

test("the owner sees the computers of everybody and can disconnect them, and nobody else can", async () => {
  const guri = openGateway();
  const [hers, theirs] = [await fake(guri, "emilia"), await fake(guri, "ana")];
  expect((await listed(guri, "emilia")).map(({ title }) => title).sort()).toEqual(["fake", "fake of @ana"]);
  expect((await listed(guri, "ana")).map(({ title }) => title)).toEqual(["fake"]);
  const of = async (title) => (await listed(guri, "emilia")).find((one) => one.title === title).name;
  await expect(guri.call("DELETE /computers/:computer", { computer: await of("fake") }, { person: "ana" })).rejects.toThrow("you do not have that computer");
  await guri.call("DELETE /computers/:computer", { computer: await of("fake of @ana") }, { person: "emilia" });
  expect(await refused(guri, theirs.token)).toEqual([401, 401]);
  expect(await listed(guri, "ana")).toEqual([]);
  await Promise.all([hers.close(), theirs.close()]);
  end(guri);
});

test("of what a computer says that a job did, only what a job says arrives, with the end of its texts", async () => {
  const guri = openGateway();
  const computer = await fake(guri, "emilia");
  const said = { output: `start${"x".repeat(50)}end`, errors: { evil: true }, code: "0", stopped: "1", after: { start: "evil" }, env: { A: "1" } };
  const answer = async (path, input, ran) => {
    const got = guri.call(path, input, who(guri, "emilia"));
    const { job } = await computer.order();
    await computer.say([{ job, n: 1, ran }]);
    return got;
  };
  const run = { command: ["true"], seconds: 5 };
  const short = await answer("host/computer/run", { ...run, maxChars: 10 }, said);
  expect(short).toEqual({ output: "xxxxxxxend", errors: "" });
  expect((await answer("host/computer/run", run, said)).output).toBe(said.output);
  const long = "e".repeat(5_000);
  const turn = await answer("host/computer/turn", { command: ["true"], listener: "none" }, { output: long, errors: long, code: 3 });
  expect([turn.output.length, turn.errors.length, turn.code]).toEqual([1_000, 1_000, 3]);

  const failed = guri.call("host/computer/run", run, who(guri, "emilia")).catch(({ message }) => message);
  const { job } = await computer.order();
  expect(await computer.say([{ job, n: 1 }])).toBe(200);
  expect(await failed).toBe("it failed there");
  await computer.close();
  end(guri);
});

test("a computer only gets the work of who added it", async () => {
  const guri = openGateway();
  const computer = await fake(guri, "ana");
  const none = "you have no computer connected";
  await expect(guri.call("host/computer/turn", { command: ["true"], listener: "none" }, who(guri, "emilia"))).rejects.toThrow(none);
  await expect(guri.call("host/computer/run", { command: ["true"], seconds: 5 }, who(guri, "emilia"))).rejects.toThrow(none);
  // Also when the bot that does it was given the work by another one.
  await expect(guri.call("host/computer/turn", { command: ["true"], listener: "none" }, { ...who(guri, "ana"), starter: "emilia" })).rejects.toThrow(none);
  await computer.close();
  end(guri);
});

test("a computer tells its load with what it already sends, only to who sees it, and only what is a load", async () => {
  const guri = openGateway();
  const [mine, hers] = [await fake(guri, "emilia"), await fake(guri, "ana")];
  const tell = (computer, load) => post(guri, "/computers/results", { token: computer.token, events: [], machines: [], load });
  await tell(mine, { cpu: 0.5, memory: [1e9, 4e9], disk: [1, 0] });
  await tell(hers, { cpu: 0.25, memory: "all of it" });
  const boxes = async (person) => (await guri.call("GET /settings", { section: "machines" }, { person })).sections[0].groups.flatMap(({ options }) => options).find(({ type }) => type === "map").around;
  const loadsOf = async (person) => (await boxes(person)).map(({ title, load }) => [title, load.map((one) => `${one.title} ${one.text}`)]).sort();
  expect(await loadsOf("emilia")).toEqual([["fake of @ana", []], ["fake", ["Processor 50%", "Memory 1 of 4 GB"]]]);
  expect(await loadsOf("ana")).toEqual([["fake", ["Processor 25%"]]]);
  await Promise.all([mine.close(), hers.close()]);
  end(guri);
});

test("a load of two minutes ago is not shown, and it is asked again of the computer", async () => {
  const guri = openGateway();
  const computer = await fake(guri, "emilia");
  const load = async () => {
    const [{ help, groups }] = (await guri.call("GET /settings", { section: "machines" }, { person: "emilia" })).sections;
    const map = groups.flatMap(({ options }) => options).find(({ type }) => type === "map");
    return { help, of: map.around[0].load.map(({ title }) => title), gateway: map.middle.load.map(({ title }) => title) };
  };
  await post(guri, "/computers/results", { token: computer.token, events: [], machines: [], load: { cpu: 0.5 } });
  expect(await load()).toMatchObject({ of: ["Processor"], gateway: expect.arrayContaining(["Processor", "Memory"]) });
  setSystemTime(Date.now() + 180_000);
  try {
    expect((await load()).of).toEqual([]);
    expect(await computer.order()).toEqual({ load: true });
  } finally {
    setSystemTime();
  }
  await computer.close();
  end(guri);
});

test("a guest adds no computer, and who becomes one loses theirs", async () => {
  const guri = openGateway();
  const roleOf = (role) => guri.call("PUT /agents/:name/role", { name: "ana", role }, { person: "emilia" });
  const ana = await client(guri).login("ana");
  const computer = await fake(guri, "ana");
  const { code } = await ana.ask("POST /computers/codes");
  await roleOf("guest");
  expect(await refused(guri, computer.token)).toEqual([401, 401]);
  expect((await post(guri, "/computers", { code, name: "late" })).status).toBe(403);
  const guest = await client(guri).login("ana");
  expect([await guest.status("GET /computers"), await guest.status("POST /computers/codes")]).toEqual([403, 403]);

  await roleOf("member");
  const again = await fake(guri, "ana");
  guri.people.give("ana", "guest", "emilia"); // with nothing that tells the plugin
  expect(await refused(guri, again.token)).toEqual([401, 401]);
  await Promise.all([computer.close(), again.close()]);
  end(guri);
});
