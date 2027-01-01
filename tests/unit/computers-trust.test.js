/** What a computer cannot do: stay when its person loses their access, be trusted with what it says, or run for another person, if it is not of the owner. */
import { expect, setSystemTime, test } from "bun:test";
import { connect as connectTo } from "../../src/client.js";
import { PASSWORD, client, close, createGateway, provider, settle, until } from "../setup.js";

function end(guri) {
  guri.close();
  close(guri);
}

const codeOf = async (guri, person) => (await guri.call("POST /computers/codes", {}, { person })).code;
const listed = async (guri, person) => (await guri.call("GET /settings", {}, { person })).sections.find(({ name }) => name === "machines").groups.flatMap(({ options }) => options).find(({ type }) => type === "map")?.around.flatMap(({ title, state, options }) => options.filter(({ name }) => name.endsWith(".remove")).map(({ change }) => ({ name: change.input.computer, title, help: state.split(" · ")[0].split(" since ")[0] }))) ?? [];
const who = (guri, person, bot = "guri") => ({ bot, person, channel: guri.channelId("terminal"), wrote: true });
const post = (guri, path, body) => fetch(`${guri.url}${path}`, { method: "POST", body: JSON.stringify(body) });

const join = async (guri, person) => (await (await post(guri, "/computers", { code: await codeOf(guri, person), name: "fake" })).json()).token;

/** A computer that says what the test wants. */
async function fake(guri, person, token) {
  token ??= await join(guri, person);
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

test("without access a token is worth nothing, also if the plugin was not told", async () => {
  const guri = createGateway();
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
  const guri = createGateway();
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
  const guri = createGateway();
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

test("starting from zero ends the computers of the other people", async () => {
  const guri = createGateway();
  const [mine, hers] = [await fake(guri, "emilia"), await fake(guri, "ana")];
  await guri.call("computers/reset", { owner: "emilia" });
  expect(await refused(guri, hers.token)).toEqual([401, 401]);
  expect(await mine.say([])).toBe(200);
  expect((await listed(guri, "emilia")).map(({ title }) => title)).toEqual(["fake"]);
  // The page of the settings with the computers takes the ones of this plugin too.
  expect(JSON.stringify(await guri.call("GET /settings", {}, { person: "emilia" }))).toContain("fake");
  await Promise.all([mine.close(), hers.close()]);
  end(guri);
});

test("the owner sees the computers of everybody and can disconnect them, and nobody else can", async () => {
  const guri = createGateway();
  const [hers, theirs] = [await fake(guri, "emilia"), await fake(guri, "ana")];
  expect((await listed(guri, "emilia")).map(({ title }) => title).sort()).toEqual(["fake", "fake of ana"]);
  expect((await listed(guri, "ana")).map(({ title }) => title)).toEqual(["fake"]);
  const of = async (title) => (await listed(guri, "emilia")).find((one) => one.title === title).name;
  await expect(guri.call("DELETE /computers/:computer", { computer: await of("fake") }, { person: "ana" })).rejects.toThrow("you do not have that computer");
  await guri.call("DELETE /computers/:computer", { computer: await of("fake of ana") }, { person: "emilia" });
  expect(await refused(guri, theirs.token)).toEqual([401, 401]);
  expect(await listed(guri, "ana")).toEqual([]);
  await Promise.all([hers.close(), theirs.close()]);
  end(guri);
});

test("of what a computer says that a job did, only what a job says arrives, with the end of its texts", async () => {
  const guri = createGateway();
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

  const failed = guri.call("host/computer/run", run, who(guri, "emilia")).catch(({ message }) => message);
  const { job } = await computer.order();
  expect(await computer.say([{ job, n: 1 }])).toBe(200);
  expect(await failed).toBe("it failed there");
  await computer.close();
  end(guri);
});

test("a computer only gets the work of who added it", async () => {
  const guri = createGateway();
  const computer = await fake(guri, "ana");
  const none = "you have no computer connected";
  await expect(guri.call("host/computer/run", { command: ["true"], seconds: 5 }, who(guri, "emilia"))).rejects.toThrow(none);
  // Also when the bot that does it was given the work by another one.
  await expect(guri.call("host/computer/run", { command: ["true"], seconds: 5 }, { ...who(guri, "ana"), starter: "emilia" })).rejects.toThrow(none);
  await computer.close();
  end(guri);
});

const run = { command: ["true"], seconds: 5 };
/** Runs something for a person, and returns the order that the computer gets. */
async function orderOf(guri, computer, person) {
  const ran = guri.call("program/run", run, { ...who(guri, person), host: "computer" });
  const { job, ...order } = await computer.order();
  await computer.say([{ job, n: 1, ran: { output: "", errors: "", code: 0 } }]);
  expect((await ran).code).toBe(0);
  return order;
}

test("the computer of the owner is for everybody but the guests, each one with their own place, and follows who is the owner", async () => {
  const guri = createGateway();
  const has = (person) => guri.hosts.of(person).some(({ name }) => name === "computer");
  const hers = await fake(guri, "emilia");
  await until(() => has("ana"), "ana can use it");
  expect(guri.hosts.titleOf("computer", "ana")).toBe("fake");
  expect([(await orderOf(guri, hers, "emilia")).person, (await orderOf(guri, hers, "ana")).person]).toEqual(["emilia", "ana"]);
  expect((await guri.call("host/computer/place", {}, who(guri, "ana"))).text).toContain("fake, which is of the owner of this guri");

  const machines = ["emilia", "ana"].map((person) => ({ bot: "guri", channel: guri.channelId("terminal"), person, state: "on", at: 1 }));
  await post(guri, "/computers/results", { token: hers.token, events: [], machines });
  await until(() => guri.machines.length === 2);
  const seen = JSON.stringify((await guri.call("GET /settings", { section: "machines" }, { person: "ana" })).sections);
  expect([seen.includes("1 environment on"), seen.includes("for emilia"), seen.includes("for the agents of everybody")]).toEqual([true, false, true]);

  const adding = async (person) => JSON.stringify(await guri.call("GET /computers", {}, { person }));
  expect([(await adding("emilia")).includes("everybody"), (await adding("ana")).includes("Only your agents")]).toEqual([true, true]);

  guri.people.give("ana", "guest", "emilia");
  await expect(guri.call("program/run", run, { ...who(guri, "ana"), host: "computer" })).rejects.toThrow("only a member");
  guri.people.give("ana", "member", "emilia");

  await guri.call("PUT /owner", { name: "ana", password: PASSWORD }, { person: "emilia" });
  expect([has("emilia"), has("ana")]).toEqual([true, false]);
  await expect(guri.call("host/computer/run", run, who(guri, "ana"))).rejects.toThrow("you have no computer connected");
  const theirs = await fake(guri, "ana");
  expect((await orderOf(guri, theirs, "ana")).person).toBe("ana");
  await hers.close();
  await theirs.close();
  end(guri);
});

test("what another person waits for never goes to the computer of who is not the owner anymore", async () => {
  const guri = createGateway();
  const token = await join(guri, "emilia");
  const waits = guri.call("host/computer/run", run, who(guri, "ana")).catch(({ message }) => message);
  await Bun.sleep(300); // it waits for the computer, which is away
  const give = (from, name) => guri.call("PUT /owner", { name, password: PASSWORD }, { person: from });
  await give("emilia", "ana");
  const first = await fake(guri, "emilia", token);
  expect(await waits).toContain("you have no computer connected");
  expect((await orderOf(guri, first, "emilia")).person).toBe("emilia"); // and it is the first one that it gets

  await give("ana", "emilia");
  const sent = guri.call("host/computer/run", run, who(guri, "ana")).catch(({ message }) => message);
  expect((await first.order()).person).toBe("ana");
  await give("emilia", "ana");
  const again = await fake(guri, "emilia", token); // it did not get that order, so it would be sent again
  expect(await sent).toContain("is not of the owner anymore");
  expect((await orderOf(guri, again, "emilia")).person).toBe("emilia");
  await Promise.all([first.close(), again.close()]);
  end(guri);
});

test("who has a computer uses theirs before the one of the owner, which is for when theirs is away", async () => {
  const guri = createGateway();
  const hers = await fake(guri, "emilia");
  await join(guri, "ana"); // it never connects
  expect((await orderOf(guri, hers, "ana")).person).toBe("ana");
  const theirs = await fake(guri, "ana");
  const ran = guri.call("host/computer/run", run, who(guri, "ana", "helper"));
  const { job, bot } = await theirs.order();
  await theirs.say([{ job, n: 1, ran: { code: 0 } }]);
  expect([bot, (await ran).code]).toEqual(["helper", 0]);
  expect((await orderOf(guri, hers, "ana")).person).toBe("ana"); // the files of this one are there
  await Promise.all([hers.close(), theirs.close()]);
  end(guri);
});

test("what runs in the computer of the owner for somebody who loses their access is ended", async () => {
  const guri = createGateway();
  const computer = await fake(guri, "emilia");
  await until(() => guri.hosts.of("ana").some(({ name }) => name === "computer"));
  provider.answers = [[["bash", { command: "sleep 60" }]]];
  await guri.call("POST /messages", { channel: "terminal", text: "@guri run it", host: "computer" }, { person: "ana" });
  const { job } = await computer.order();
  await guri.call("DELETE /agents/:name/password", { name: "ana" }, { person: "emilia" });
  expect(await computer.order()).toEqual({ stop: job });
  await computer.say([{ job, n: 1, ran: { code: 1 } }]);
  await settle(guri);
  await computer.close();
  end(guri);
});

test("a computer tells its load with what it already sends, only to who sees it, and only what is a load", async () => {
  const guri = createGateway();
  const [mine, hers] = [await fake(guri, "emilia"), await fake(guri, "ana")];
  const tell = (computer, load) => post(guri, "/computers/results", { token: computer.token, events: [], machines: [], load });
  await tell(mine, { cpu: 0.5, memory: [1e9, 4e9], disk: [1, 0] });
  await tell(hers, { cpu: 0.25, memory: "all of it" });
  const boxes = async (person) => (await guri.call("GET /settings", { section: "machines" }, { person })).sections[0].groups.flatMap(({ options }) => options).find(({ type }) => type === "map").around;
  const loadsOf = async (person) => (await boxes(person)).map(({ title, load }) => [title, load.map((one) => `${one.title} ${one.text}`)]).sort();
  expect(await loadsOf("emilia")).toEqual([["fake of ana", []], ["fake", ["Processor 50%", "Memory 1 of 4 GB"]]]);
  expect(await loadsOf("ana")).toEqual([["fake of emilia", []], ["fake", ["Processor 25%"]]]);
  await Promise.all([mine.close(), hers.close()]);
  end(guri);
});

test("a load of two minutes ago is not shown, and it is asked again of the computer", async () => {
  const guri = createGateway();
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
  const guri = createGateway();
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

/** Turns the plugin on or off, and opens the gateway again. */
async function turn(guri, on) {
  await guri.call("PUT /plugins/:name", { name: "computers", on }, { person: "emilia" });
  guri.opened = guri.config;
  guri.readPaths();
}

test("the owner turns the computers off where they are, which asks only if there is one, and on again they are back", async () => {
  const guri = createGateway();
  guri.opened = guri.config;
  const optionsOf = async (person) => (await guri.call("GET /settings", { section: "machines" }, { person })).sections[0].groups.flatMap(({ options }) => options);
  const find = async (name, person = "emilia") => (await optionsOf(person)).find((one) => one.name === name);
  const at = "machines.plugin.computers";
  expect(await find(at)).toMatchObject({ value: true, confirm: undefined });
  expect(await find(at, "ana")).toBeUndefined();
  expect(await find("computers.add", "ana")).toBeDefined();

  const computer = await fake(guri, "ana");
  await until(async () => (await find(at)).confirm?.includes("disconnected"), "it asks before");
  await turn(guri, false);
  expect(await find(at)).toMatchObject({ value: false });
  expect(await find("computers.add", "ana")).toBeUndefined();
  expect(await refused(guri, computer.token)).toEqual([404, 404]);
  await turn(guri, true);
  expect(await computer.say([])).toBe(200);
  await computer.close();
  end(guri);
});

test("who loses their access while the computers are off has none when they are on again, also as a member again", async () => {
  const guri = createGateway();
  const computer = await fake(guri, "ana");
  await turn(guri, false);
  for (const role of ["guest", "member"]) await guri.call("PUT /agents/:name/role", { name: "ana", role }, { person: "emilia" });
  await turn(guri, true);
  expect(await refused(guri, computer.token)).toEqual([401, 401]);
  await computer.close();
  end(guri);
});
