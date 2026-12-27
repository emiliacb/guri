/** The turns that run whole in a machine of the false boat of tests/boat.js. */
import { afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { RUN, at, openBoat, runs, turnOn, wake } from "../boat.js";
import { close, provider, say, settle, until } from "../setup.js";

let boat;
afterEach(() => boat.close());

const createOn = (...how) => turnOn(boat, ...how);

/** What a bot reads after some commands. */
async function bash(guri, commands, bot = "guri") {
  provider.answers = [commands.map((command) => ["bash", { command }]), "done"];
  await say(guri, `@${bot} run it`);
  return provider.requests.at(-1).messages.at(-1).content.map(({ content }) => content);
}

test("a turn runs whole in the machine, and goes on without doing anything twice when the connection is cut", async () => {
  boat = openBoat();
  const guri = createOn();
  provider.answers = [RUN, RUN, "ok"];
  expect(await say(guri, "@guri hello")).toBe("ok"); // its machine is not on, so it begins here and ends here
  expect(boat.commands.some(({ detached }) => detached)).toBe(false);
  provider.requests.length = 0;
  expect(await say(guri, "@guri hello")).toBe("ok"); // also without commands
  expect(boat.commands.filter(({ detached }) => detached)).toHaveLength(1);
  provider.answers = [[["bash", { command: "echo x >> times; sleep 0.5; cat times" }], ["config", {}]], "done"];
  const said = say(guri, "@guri run it");
  await until(() => guri.find("m.content ->> '$.call' IS NOT NULL").length);
  boat.cut();
  expect(await said).toBe("done");
  const [ran, config] = provider.requests.at(-1).messages.at(-1).content;
  expect([ran.content, config.content.includes("bash_seconds")]).toEqual(["x", true]);
  expect(provider.requests).toHaveLength(3);
  close(guri);
}, 20_000);

test("nothing of a turn that lost its machine goes on, neither there nor here", async () => {
  boat = openBoat();
  const guri = createOn();
  await wake(guri);
  const step = Promise.withResolvers();
  provider.answers = [step.promise];
  const said = say(guri, "@guri run it");
  await until(() => provider.requests.length);
  boat.fail = ({ path }) => path.endsWith("/stream") ? { status: 400, code: "invalid", message: "broken" } : undefined;
  boat.cut();
  await until(() => provider.signal.aborted);
  expect(boat.requests.some(({ method }) => method === "DELETE")).toBe(true);
  step.resolve([["bash", { command: "echo late > late" }]]);
  expect(await said).toBe("guri could not finish: Boat: broken (invalid)");
  expect(guri.find("m.content ->> '$.blocks' IS NOT NULL")).toEqual([]);
  expect(await runs(guri, "ls")).toBe("(no output)");
  close(guri);
});

test("only its commands run in the machine if the settings say it, for all or for a channel, and a turn ends as it began", async () => {
  boat = openBoat();
  const guri = createOn();
  const turns = () => boat.commands.filter(({ detached }) => detached).length;
  guri.config.channels.terminal = { in_machine: "commands" };
  guri.saveConfig(guri.config);
  expect(await bash(guri, ["pwd"])).toEqual([expect.stringMatching(/bx_\d+\/workspace$/)]);
  expect(turns()).toBe(0);
  await wake(guri, "guri", "guri/emilia");
  await say(guri, "hello", "guri/emilia");
  expect(turns()).toBe(1);

  provider.answers = [[["bash", { command: "sleep 0.5; echo one" }]], [["bash", { command: "echo two" }]], "done"];
  const said = say(guri, "go on", "guri/emilia");
  await until(() => turns() === 2);
  await guri.call("PATCH /config", { in_machine: "commands" }, { person: "emilia" });
  expect(await said).toBe("done");
  expect(boat.commands.filter(({ command }) => command.includes("echo two"))).toEqual([]);
  expect(() => guri.call("PATCH /config", { in_machine: "moon" }, { person: "emilia" })).toThrow("agent, commands");
  close(guri);
});

test("a turn goes on in its machine while the gateway is closed, and its command runs once", async () => {
  boat = openBoat();
  const guri = createOn();
  await wake(guri);
  provider.answers = [[["bash", { command: "echo x >> times; sleep 1.5; cat times" }]]];
  guri.send("@guri run it", { channel: guri.channelId("terminal"), author: "emilia" });
  await until(() => guri.find("m.content ->> '$.call' IS NOT NULL").length);
  await until(() => existsSync(join(boat.boxes[0].home, "workspace", "times")));
  await guri.stop();
  close(guri);
  await guri.plugins.forget();

  const other = createOn({}, guri.dir);
  provider.answers = ["done"];
  other.pump();
  await settle(other);
  expect(other.find("m.content ->> '$.text' IS NOT NULL").at(-1).content.text).toBe("done");
  expect(provider.requests.at(-1).messages.at(-1).content[0].content).toBe("x");
  close(other);
});

test("stopping a turn ends its program and its command in the machine", async () => {
  boat = openBoat();
  const guri = createOn();
  const command = `sleep 76.${process.pid}`;
  const running = () => Bun.spawnSync(["pgrep", "-f", command]).stdout.toString();
  provider.answers = [[["bash", { command }]]];
  await wake(guri);
  const said = say(guri, "@guri run it");
  await until(running);
  await guri.call("DELETE /channels/:channel/turn", { channel: "terminal" }, { person: "emilia" });
  expect(await said).toBe("emilia stopped guri.");
  await until(() => !running());
  close(guri);
});

test("the program of a turn goes on when the gateway is gone, and ends when the turn is stopped", async () => {
  for (const stops of [false, true]) {
    boat = openBoat();
    const guri = createOn();
    const { turn } = await guri.plugins.load("boat"); // without the gateway, to close its side alone
    const [gone, stopped] = [new AbortController(), new AbortController()];
    const who = { dir: newFolder(), key: "boat_test", settings: { url: boat.url }, bot: "guri", channel: 1, person: "emilia", wrote: true, signal: Object.assign(AbortSignal.any([gone.signal, stopped.signal]), { stopped: stopped.signal }), call: async () => ({ text: "pass" }) };
    const running = turn({ command: ["sleep", "20"], listener: "none" }, who).catch(() => {});
    await until(() => boat.commands.some(({ detached }) => detached));
    (stops ? stopped : gone).abort();
    if (stops) await running;
    else await Bun.sleep(1_000);
    expect(boat.requests.some(({ method }) => method === "DELETE")).toBe(stops);
    if (!stops) {
      stopped.abort();
      await running;
      boat.close();
    }
    close(guri);
  }
}, 20_000);
