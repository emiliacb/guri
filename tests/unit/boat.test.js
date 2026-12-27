/** The plugin boat, against the one of tests/boat.js. It never reaches boat.dev. */
import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tryOut } from "../../src/gateway.js";
import { readMachines } from "../../src/rows.js";
import { RUN, at, lines, openBoat, renew, runs, turnOn, wake, watch } from "../boat.js";
import { PASSWORD, close, createData, createGuri, lastRead, provider, say, until } from "../setup.js";

let boat;
afterEach(() => boat.close());

const createOn = (...how) => turnOn(boat, ...how);
const agents = () => boat.boxes.map(({ labels }) => labels.agent).sort();
/** The machines that started, when they can be used. */
const ready = (count) => until(() => boat.boxes.length === count && new Set(boat.requests.filter(({ method }) => method === "PATCH").map(({ path }) => path)).size === count, () => `${count} machines`);

test("an agent has another machine in each channel, also inside another one, and for each person", async () => {
  boat = openBoat();
  const guri = createOn();
  guri.create("terminal/trip", "emilia");
  const places = [["guri", "terminal", "emilia"], ["guri", "terminal", "ana"], ["helper", "terminal", "emilia"], ["guri", "terminal/trip", "emilia"], ["guri", "guri/emilia", "emilia"]];
  for (const [i, place] of places.entries()) expect(await runs(guri, `ls; echo ${i} > note${i}`, ...place)).toBe("(no output)");
  expect(boat.boxes).toHaveLength(places.length);
  for (const [i, place] of places.entries()) expect(await runs(guri, "ls", ...place)).toBe(`note${i}`);
  expect(boat.boxes).toHaveLength(places.length);
  await expect(guri.call("agent/wake", {}, { bot: "guri", person: "emilia" })).rejects.toThrow("it is not known who a machine is for");
  close(guri);
});

test("what a bot asks another one is done in the machine of the person who began it", async () => {
  boat = openBoat();
  const guri = createOn();
  for (const person of ["emilia", "ana"]) {
    provider.answers = [RUN, "@helper look for a hotel", RUN, "found"];
    await say(guri, "@guri plan it", "terminal", person);
    await until(() => boat.boxes.filter(({ labels }) => labels.person === person).length === 2);
  }
  expect(boat.boxes.map(({ labels }) => `${labels.agent} ${labels.person}`).sort()).toEqual(["guri ana", "guri emilia", "helper ana", "helper emilia"]);
  close(guri);
});

test("without its setting the plugin does nothing", () => {
  boat = openBoat();
  const guri = createGuri();
  expect([...guri.paths.values()].filter(({ plugin, key }) => plugin === "boat" || key?.name === "boat-api-key")).toEqual([]);
  close(guri);
});

test("without machines of their own, only the owner can run programs", async () => {
  boat = openBoat();
  const guri = createGuri();
  expect(await runs(guri, "echo hi")).toBe("hi");
  await expect(runs(guri, "echo hi", "guri", "terminal", "ana")).rejects.toThrow("only emilia can use the agents that run programs here");
  close(guri);
});

test("each agent that runs something gets a machine, and only those", async () => {
  boat = openBoat();
  const guri = createOn();
  guri.saveAgent({ name: "nobody", model: "sonnet", password: null });
  await say(guri, "/help");
  await say(guri, "/compact", "guri/emilia");
  await say(guri, "nobody is named");
  expect(await say(guri, "@guri hello")).toBe("ok");
  await Bun.sleep(50);
  expect(boat.requests).toEqual([]);

  provider.answers = [RUN, "ok", RUN, "ok"];
  await say(guri, "hello", "guri/emilia");
  await say(guri, "@helper hello");
  await ready(2);
  expect(agents()).toEqual(["guri", "helper"]);
  expect(new Set(boat.boxes.map(({ labels }) => labels.guri)).size).toBe(1);
  expect(boat.requests.find(({ method, path }) => method === "POST" && path === "/sandboxes").body).toMatchObject({ type: "small", noEnv: true, monitoring: false });
  close(guri);
});

test("a chat that another bot sends starts the machine of who gets it", async () => {
  boat = openBoat();
  const guri = createOn();
  provider.answers = [RUN, "@helper look for a hotel", RUN, "found"];
  await say(guri, "@guri plan it");
  await ready(2);
  expect(agents()).toEqual(["guri", "helper"]);
  close(guri);
});

test("many commands at once make only one machine", async () => {
  boat = openBoat({ startMs: 1_000 });
  const guri = createOn();
  await Promise.all([wake(guri), wake(guri), wake(guri)]);
  expect(boat.boxes).toHaveLength(1);
  close(guri);
});

test("the machine is the same for the next message, also after the gateway opens again", async () => {
  boat = openBoat();
  const guri = createOn();
  await wake(guri);
  await say(guri, "@guri hello");
  close(guri);
  await guri.plugins.forget(); // so nothing is left in memory
  const other = createOn({}, guri.dir);
  await wake(other);
  expect(boat.boxes).toHaveLength(1);
  close(other);

  const stranger = createOn();
  await wake(stranger);
  expect(boat.boxes).toHaveLength(2);
  close(stranger);
});

test("a lost answer does not make two machines, and one whose disk is gone is replaced", async () => {
  boat = openBoat();
  const guri = createOn();
  let left = 1;
  boat.fail = ({ method, path }) => method === "POST" && path === "/sandboxes" && left-- > 0 ? "lost" : undefined;
  await wake(guri);
  expect(boat.boxes).toHaveLength(1);

  Object.assign(boat.boxes[0], { stopsAt: 0, expired: true });
  await wake(guri);
  expect(boat.boxes).toHaveLength(2);
  close(guri);
});

test("too many starts wait for their turn, or say when it can be tried again", async () => {
  boat = openBoat();
  const guri = createOn();
  let left = 1;
  boat.fail = ({ method }) => method === "POST" && left-- > 0 ? { status: 429, code: "rate_limited", message: "too many starts", after: 1 } : undefined;
  await wake(guri);
  expect(boat.boxes).toHaveLength(1);
  boat.fail = ({ method }) => method === "POST" ? { status: 429, code: "rate_limited", message: "too many starts", after: 3_600 } : undefined;
  await expect(wake(guri, "helper")).rejects.toThrow("the machine of helper did not start: Boat: too many starts (rate_limited). It can be tried again in 3600 s");
  close(guri);
});

test("when boat fails the bot answers all the same", async () => {
  boat = openBoat();
  const guri = createOn();
  boat.fail = () => ({ status: 402, code: "billing_required", message: "there is no money left" });
  expect(await say(guri, "@guri hello")).toBe("ok");
  await expect(wake(guri)).rejects.toThrow("there is no money left (billing_required)");
  boat.fail = () => undefined;
  guri.keys["boat-api-key"] = "";
  expect(await say(guri, "@guri hello")).toBe("guri could not finish: Boat cannot be used now: the Boat API key is missing");
  await expect(wake(guri)).rejects.toThrow("API key is missing");
  guri.keys["boat-api-key"] = "boat_other";
  await expect(wake(guri)).rejects.toThrow("rejected the API key");
  close(guri);
});

test("checking the code with the plugin on asks nothing to boat", async () => {
  boat = openBoat();
  const guri = createOn();
  await tryOut(guri.dir);
  expect(boat.requests).toEqual([]);
  close(guri);
});

/** What a bot reads after some commands. */
async function bash(guri, commands, bot = "guri") {
  provider.answers = [commands.map((command) => ["bash", { command }]), "done"];
  await say(guri, `@${bot} run it`);
  return provider.requests.at(-1).messages.at(-1).content.map(({ content }) => content);
}

test("the commands of a bot run in its machine, with the same limits and texts", async () => {
  const own = String(process.pid).padStart(6, "0"); // another run of this at the same time has its own sleeps
  boat = openBoat();
  const guri = createOn();
  Object.assign(guri.config.defaults, { bash_seconds: 2, bash_chars: 3_000 });
  guri.saveConfig(guri.config);
  const results = await bash(guri, ["echo \"it's\" 'mine' > note; pwd; exit 3", "cat note", "true", "echo out; echo err >&2", `echo begins; sleep 77.${own}1 & sleep 77.${own}2`, "head -c 200000 /dev/zero | tr '\\0' x; echo; echo END", `sleep 78.${own} >/dev/null 2>&1 & echo left`]);
  expect(results[0]).toMatch(/bx_\d+\/workspace\n\[ended with code 3\]$/);
  expect(results.slice(1, 5)).toEqual(["it's mine", "(no output)", "out\nerr", "begins\n[stopped after 2 s]"]);
  expect(results[5]).toMatch(/^\[long output: this is only the end\]\nx+\nEND$/);
  expect(results[6]).toBe("left");
  expect(Bun.spawnSync(["pgrep", "-f", `sleep 77.${own}`]).stdout.toString()).toBe("");
  expect(Bun.spawnSync(["pkill", "-f", `sleep 78.${own}`]).exitCode).toBe(0); // in the background it goes on
  expect(existsSync(join(guri.dir, "workspace"))).toBe(false);

  expect(await bash(guri, ["cat note; ls"], "helper")).toEqual(["cat: note: No such file or directory"]);
  expect(boat.boxes).toHaveLength(2);
  close(guri);
}, 20_000);

test("the machine never sends more output than what is kept", async () => {
  boat = openBoat();
  const guri = createOn();
  let sent = 0;
  const { fetch } = globalThis;
  globalThis.fetch = async (...request) => {
    const response = await fetch(...request);
    return new Response(response.body.pipeThrough(new TransformStream({ transform(chunk, to) { sent += chunk.length; to.enqueue(chunk); } })), response);
  };
  try { await bash(guri, ["head -c 5000000 /dev/zero | tr '\\0' x"]); } finally { globalThis.fetch = fetch; }
  expect(sent).toBeLessThan(300_000);
  close(guri);
});

test("a command never runs on this machine when boat fails", async () => {
  boat = openBoat();
  const guri = createOn();
  const mark = join(guri.dir, "mark");
  const run = () => {
    provider.answers = [[["bash", { command: `touch ${mark}` }]], "done"];
    return say(guri, "@guri run it");
  };
  boat.fail = () => ({ status: 403, code: "forbidden", message: "not with this key" });
  expect(await bash(guri, [`touch ${mark}`])).toEqual(["Error: Boat: not with this key (forbidden)"]);
  boat.fail = ({ path }) => path.endsWith("/commands") ? { status: 500, code: "internal", message: "broken" } : undefined;
  expect(await bash(guri, [`touch ${mark}`])).toEqual(["Error: Boat: broken (internal)"]);
  boat.fail = () => undefined;
  await wake(guri); // from here the whole turn is there
  provider.requests.length = 0;
  boat.fail = ({ body }) => body?.detached ? { status: 400, code: "invalid", message: "broken" } : undefined;
  expect(await run()).toBe("guri could not finish: Boat: broken (invalid)");
  expect(provider.requests).toEqual([]);
  boat.fail = () => undefined;
  guri.config.channels.terminal = { in_machine: "commands" }; // or the turn would go to the machine that does not answer
  guri.saveConfig(guri.config);
  boat.close();
  expect((await bash(guri, [`touch ${mark}`]))[0]).toMatch(/^Error: Boat does not answer/);
  expect(existsSync(mark)).toBe(false);
  close(guri);
}, 20_000);

test("a bot knows that it is in another machine", async () => {
  boat = openBoat();
  const guri = createOn();
  provider.answers = [[["config", {}]], "done"];
  await say(guri, "@guri where are you?");
  const [{ system }] = provider.requests;
  expect(system).toContain("a Linux machine of your own");
  for (const wrong of [guri.dir, "chat.db", "SKILL.md"]) expect(system).not.toContain(wrong);
  expect(system).toContain("the programs that you left running end");
  expect(lastRead()).toContain("in the machine that guri has in Boat");
  close(guri);
});

test("the token of a person is only in the environment of the program that needs it, in the machine of that person", async () => {
  boat = openBoat();
  const token = `sk-ant-oat01-${"t".repeat(40)}`;
  const step = (content) => `echo '${JSON.stringify({ type: "result", structured_output: content })}'`;
  boat.program("claude", `#!/bin/bash
cat > "${boat.root}/input"
[ "$CLAUDE_CODE_OAUTH_TOKEN" = "${token}" ] && [ -d "$HOME" ] && [ "$HOME" = "$CLAUDE_CONFIG_DIR" ] || { echo "not logged in" >&2; exit 1; }
echo "$HOME" > "${boat.root}/home"; echo "$CLAUDE_CODE_OAUTH_TOKEN" > "$HOME/saved"
if grep -q "result of" "${boat.root}/input"; then ${step({ text: "finished", calls: [] })}
else ${step({ text: "", calls: [{ name: "bash", input: { command: "env" } }] })}; fi`);
  const dir = createData();
  rmSync(join(dir, "plugins", "claude"), { recursive: true }); // so it is the included one
  const guri = createOn({}, dir);
  const logs = [];
  const { error, log } = console;
  console.error = console.log = (...parts) => logs.push(parts.join(" "));
  guri.onNotice = (_, text) => logs.push(text);
  try {
    await guri.unlock("emilia", PASSWORD);
    await guri.connect("emilia", "claude-code", token);
    expect(await say(guri, "what do you have?", "claude/emilia")).toBe("finished");
  } finally { Object.assign(console, { error, log }); }

  expect(boat.boxes.map(({ labels }) => labels.agent)).toEqual(["claude"]);
  expect(boat.commands.map(({ env }) => env?.CLAUDE_CODE_OAUTH_TOKEN).filter(Boolean)).toEqual([token, token]);
  for (const { command, stdin = "" } of boat.commands) expect(command + stdin).not.toContain(token);
  expect(JSON.stringify([logs, guri.find("TRUE"), boat.boxes])).not.toContain(token);
  expect(readFileSync(join(boat.root, "input"), "utf8")).toContain("HOME="); // what bash saw
  expect(readFileSync(join(boat.root, "input"), "utf8")).not.toContain(token);
  expect(existsSync(readFileSync(join(boat.root, "home"), "utf8").trim())).toBe(false);
  close(guri);
}, 20_000);

test("a machine stops when its agent is idle, and starts again with its disk", async () => {
  boat = openBoat();
  const guri = createOn({ idle_seconds: 1_000 });
  await bash(guri, ["echo kept > note"]);
  const [box] = boat.boxes;
  const left = () => Math.round((box.stopsAt - Date.now()) / 1_000);
  expect(left()).toBeWithin(995, 1_001);

  const asked = boat.requests.length;
  await guri.call("bash/run", { command: "true" }, at(guri));
  expect(boat.requests.length - asked).toBe(1); // there is time left, so only the command
  box.stopsAt = Date.now() + 400_000;
  await say(guri, "@guri hello");
  await until(() => left() > 990);

  box.stopsAt = 0; // boat stops it
  expect(await bash(guri, ["cat note"])).toEqual(["kept"]);
  box.stopsAt = 0; // and now in the middle of a turn
  expect(await guri.call("bash/run", { command: "cat note" }, at(guri))).toBe("kept");
  expect(boat.requests.filter(({ path }) => path.endsWith("/resume"))).toHaveLength(2);
  expect(boat.boxes).toHaveLength(1);
  close(guri);
}, 20_000);

test("a machine is there for as long as a command can take, even if its idle time is short", async () => {
  boat = openBoat();
  const guri = createOn({ idle_seconds: 1 });
  await bash(guri, ["true"]);
  expect(boat.boxes[0].ttlSeconds).toBeGreaterThanOrEqual(60);
  close(guri);
});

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
});

test("the files that a machine has where the agent worked before go to where it works now, and none is lost", async () => {
  boat = openBoat();
  const guri = createOn();
  await wake(guri);
  const [{ home }] = boat.boxes;
  const [old, now] = [join(home, "guri", "workspace"), join(home, "workspace")];
  rmSync(now, { recursive: true });
  mkdirSync(old, { recursive: true });
  writeFileSync(join(old, "note"), "kept");
  expect(await Promise.all([runs(guri, "cat note"), runs(guri, "cat note")])).toEqual(["kept", "kept"]);
  expect(existsSync(old)).toBe(false);

  mkdirSync(old);
  writeFileSync(join(old, "note"), "another");
  expect(await runs(guri, "cat note; ls")).toBe("keptnote");
  expect(readFileSync(join(old, "note"), "utf8")).toBe("another");
  close(guri);
});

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

const states = (seen) => seen.map((machines) => machines.map(({ state }) => state).join());

test("the person is told that a machine starts, that it is asleep and that it wakes up", async () => {
  boat = openBoat({ startMs: 700 });
  const guri = createOn();
  const seen = watch(guri);
  const before = Date.now();
  await wake(guri);
  expect(states(seen)).toEqual(["starting", "on"]);
  expect(seen[0][0].at).toBeWithin(before, before + 500);
  await wake(guri);
  expect(states(seen)).toEqual(["starting", "on"]); // it was on

  const path = join(guri.dir, "boat.json");
  const memory = JSON.parse(readFileSync(path, "utf8"));
  const [machine] = Object.values(memory.machines);
  machine.until = boat.boxes[0].stopsAt = Date.now() + 300;
  writeFileSync(path, JSON.stringify(memory));
  await readMachines(guri);
  const asked = boat.requests.length;
  await until(() => seen.at(-1)[0].state === "asleep");
  expect(boat.requests).toHaveLength(asked); // the plugin knows when
  expect(lines(seen)).toEqual(["The computer of guri is asleep. It wakes up when it has to run something"]);
  await until(() => Date.now() >= boat.boxes[0].stopsAt);
  await wake(guri);
  expect(states(seen)).toEqual(["starting", "on", "asleep", "waking", "on"]);
  close(guri);
});

test("a stop in the middle of a start still says when the machine is on", async () => {
  boat = openBoat({ startMs: 700 });
  const guri = createOn();
  const seen = watch(guri);
  const stop = new AbortController();
  const running = guri.call("program/run", { command: ["true"], seconds: 5 }, { ...at(guri), signal: stop.signal });
  running.catch(() => {});
  await until(() => seen.length);
  stop.abort();
  await expect(running).rejects.toThrow();
  await until(() => seen.at(-1)[0].state === "on");
  close(guri);
});

test("nobody is told of the machine of another person, also when a bot asks another one or it fails", async () => {
  boat = openBoat();
  const guri = createOn();
  const [ana, emilia] = [watch(guri, "ana"), watch(guri)];
  provider.answers = [RUN, "@helper look for a hotel", RUN, "found"];
  await say(guri, "@guri plan it", "terminal", "ana");
  await until(() => ana.at(-1)?.length === 2 && ana.at(-1).every(({ state }) => state === "on"));
  boat.boxes.find(({ labels }) => labels.agent === "guri").stopsAt = 0;
  await renew(guri, "guri", "terminal", "ana");
  boat.fail = () => ({ status: 402, code: "billing_required" });
  await expect(wake(guri, "guri", "terminal", "ana")).rejects.toThrow("billing_required");
  expect(ana.at(-1).map(({ bot, state }) => [bot, state])).toEqual([["guri", "failed"], ["helper", "on"]]);
  expect(emilia).toEqual([]);
  close(guri);
});

test("a gateway that opens again knows what each machine does without asking boat", async () => {
  boat = openBoat();
  const guri = createOn();
  await wake(guri);
  await wake(guri, "helper");
  const { channel } = at(guri);
  close(guri);
  await guri.plugins.forget(); // so nothing is left in memory
  const path = join(guri.dir, "boat.json");
  const memory = JSON.parse(readFileSync(path, "utf8"));
  memory.machines[`helper/${channel}/emilia`].until = 5;
  writeFileSync(path, JSON.stringify(memory));

  const asked = boat.requests.length;
  const other = createOn({}, guri.dir);
  const seen = watch(other);
  await readMachines(other);
  expect(seen).toEqual([[expect.objectContaining({ bot: "guri", state: "on" }), expect.objectContaining({ bot: "helper", state: "asleep", at: 5 })]]);
  expect(boat.requests).toHaveLength(asked);
  close(other);
});

test("a machine that lost its files says so while it is on", async () => {
  boat = openBoat();
  const guri = createOn();
  const seen = watch(guri);
  await wake(guri);
  Object.assign(boat.boxes[0], { stopsAt: 0, expired: true });
  await wake(guri);
  await wake(guri);
  expect(states(seen)).toEqual(["starting", "on", "waking", "starting", "on"]);
  expect(lines(seen)).toEqual(["The computer of guri is new: the files of the one before are gone, because nobody used it for weeks"]);
  Object.assign(boat.boxes[1], { id: "bx_deleted", labels: {} }); // somebody deletes it
  await wake(guri);
  expect(lines(seen)).toEqual(["The computer of guri is new: the one before was deleted in Boat, with its files"]);
  boat.boxes.at(-1).stopsAt = 0;
  await wake(guri);
  expect(lines(seen)).toEqual([]);

  boat.boxes[0].dataExpiredAt = "2026-12-24T00:00:00Z"; // what boat says of the first one by now
  Object.assign(boat.boxes.at(-1), { stopsAt: 0, expired: true });
  boat.fail = ({ method, path: asked }) => method === "POST" && asked === "/sandboxes" ? { status: 402, code: "billing_required" } : undefined;
  await expect(wake(guri)).rejects.toThrow("billing_required");
  boat.fail = () => undefined;
  await wake(guri); // the new one comes later, and the person still has to know
  expect(lines(seen)).toEqual(["The computer of guri is new: the files of the one before are gone, because nobody used it for weeks"]);
  close(guri);
}, 20_000);

test("why a machine does not start is said with what to do", async () => {
  boat = openBoat();
  const guri = createOn();
  const seen = watch(guri);
  let left = 1;
  boat.fail = ({ method }) => method === "POST" && left-- > 0 ? { status: 429, code: "rate_limited", after: 1 } : undefined;
  await wake(guri);
  expect(states(seen)).toEqual(["starting", "starting", "on"]);
  expect(seen[1][0]).toMatchObject({ text: "the starts of the plan of Boat are used up for now", again: expect.any(Number) });
  expect(new Set(seen.slice(0, 2).map(([{ at: since }]) => since)).size).toBe(1);

  boat.boxes[0].stopsAt = 0;
  await renew(guri);
  const fails = async (failure, text) => {
    boat.fail = () => failure;
    await expect(wake(guri)).rejects.toThrow();
    expect(lines(seen)).toEqual([`The computer of guri did not start: ${text}`]);
  };
  await fails({ status: 429, code: "rate_limited", after: 3_600 }, "the starts of the plan of Boat are used up for now. Write to @guri again in 60 min");
  await fails({ status: 402, code: "billing_required" }, "there is no money left in Boat. Whoever has the account has to add some at https://boat.dev/dashboard");
  await fails({ status: 429, code: "trial_compute_limit_reached", after: 1 }, "the trial of Boat ended. Whoever has the account has to choose a plan at https://boat.dev/dashboard");
  await fails({ status: 401, code: "unauthorized" }, "Boat rejected the API key. Open the gateway again with --key to change it");
  boat.fail = () => undefined;
  await runs(guri, "true");
  expect(states(seen).at(-1)).toBe("on");
  close(guri);
});
