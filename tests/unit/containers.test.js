/** The plugin containers, against the program of tests/containers.js. It never runs a real container. */
import { expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { readMachines } from "../../src/rows.js";
import { at, runs, wake } from "../boat.js";
import { openContainers, turnOn } from "../containers.js";
import { close, createGuri, provider, say, settle, until } from "../setup.js";

const stateOf = (guri) => guri.machines.map(({ state }) => state).join();

test("each agent has a container in each channel, only for the owner, which nothing of the computer goes into", async () => {
  const there = openContainers();
  const guri = turnOn(there);
  const places = [["guri", "terminal", "emilia"], ["helper", "terminal", "emilia"], ["guri", "guri/emilia", "emilia"]];
  for (const [i, place] of places.entries()) expect(await runs(guri, `ls; echo ${i} > note${i}`, ...place)).toBe("(no output)");
  for (const [i, place] of places.entries()) expect(await runs(guri, "ls", ...place)).toBe(`note${i}`);
  await expect(runs(guri, "true", "guri", "terminal", "ana")).rejects.toThrow("there is no isolated place");
  expect(guri.hosts.of("ana")).toEqual([]);
  expect(there.boxes()).toHaveLength(places.length);
  const [made] = there.calls("run");
  expect(made).toEqual(expect.arrayContaining(["-d", "--init", "--tmpfs", "/tmp", "node:24", "agent=guri", "person=emilia"]));
  for (const wrong of ["-v", "--volume", "--mount", "--rm", "--privileged"]) expect(made).not.toContain(wrong);
  close(guri);
});

test("without its setting there is no container, and a program that is not there says so", async () => {
  const guri = createGuri();
  expect(guri.paths.has("host/containers/run")).toBe(false);
  close(guri);
  const other = turnOn({ program: "no-such-program" });
  await expect(wake(other)).rejects.toThrow("no-such-program is not installed where the gateway runs");
  expect(stateOf(other)).toBe("failed");
  close(other);
});

test("why a container does not start is said, and nothing runs in another place", async () => {
  const there = openContainers();
  const guri = turnOn(there);
  there.fail("the image is not there");
  await expect(runs(guri, `touch ${there.root}/wrong`)).rejects.toThrow("the environment of guri did not start: Error response from daemon: the image is not there");
  expect(existsSync(join(there.root, "wrong"))).toBe(false);
  close(guri);
});

test("a command has its limits, and a secret is only in its environment", async () => {
  const there = openContainers();
  const guri = turnOn(there);
  const program = (command, more) => guri.call("program/run", { command: ["/bin/bash", "-c", command], seconds: 20, ...more }, at(guri));
  expect(await program('cat; echo "it\'s $WORD"; echo wrong >&2; exit 3', { input: "in ", env: { WORD: "hidden" } })).toMatchObject({ output: "in it's hidden\n", errors: "wrong\n", code: 3 });
  expect(JSON.stringify(there.calls())).not.toContain("hidden");
  const env = { DOCKER_HOST: "tcp://wrong", BASH_ENV: "/wrong", WORD: "it's \"$HOME\" `x`\nend" };
  expect((await program('echo "$DOCKER_HOST $BASH_ENV $WORD"; env | grep GURI_ENV_', { env })).output).toBe(`tcp://wrong /wrong ${env.WORD}\n`);
  const outside = JSON.parse(readFileSync(join(there.root, "variables"), "utf8"));
  expect([outside.DOCKER_HOST === env.DOCKER_HOST, outside.BASH_ENV, outside.GURI_ENV_DOCKER_HOST]).toEqual([false, undefined, env.DOCKER_HOST]);
  await expect(program("true", { env: { "A; touch wrong; B": "x" } })).rejects.toThrow("cannot be the name of a variable");
  expect((await program("printf 'x%.0s' {1..500}; echo end", { maxChars: 10 })).output).toBe("xxxxxxend\n");
  const late = `sleep 71.${process.pid}`;
  expect(await program(`echo begins; ${late} & ${late}`, { seconds: 1 })).toMatchObject({ output: "begins\n", stopped: 1 });
  await until(() => !Bun.spawnSync(["pgrep", "-f", late]).stdout.toString());
  const home = (await program("pwd; echo $HOME", { home: ["HOME"] })).output.trim().split("\n");
  expect(home[0]).toEndWith(home[1]);
  expect(existsSync(home[1])).toBe(false);
  close(guri);
}, 20_000);

test("it stops when nobody uses it, not in the middle of a command, and starts again with its files", async () => {
  const there = openContainers();
  const guri = turnOn(there, { idle_seconds: 0.5 });
  expect(await runs(guri, "echo kept > note; sleep 1; echo done")).toBe("done");
  expect(there.calls("stop")).toEqual([]);
  expect(stateOf(guri)).toBe("on");
  await until(() => stateOf(guri) === "asleep");
  expect(there.isOn(there.boxes()[0])).toBe(false);
  expect(await runs(guri, "cat note")).toBe("kept");
  expect(there.boxes()).toHaveLength(1);
  close(guri);
});

test("one that did not stop is tried again, and one that somebody deleted is not", async () => {
  const there = openContainers();
  const guri = turnOn(there, { idle_seconds: 0.3 });
  await wake(guri);
  there.fail("the daemon does not answer");
  await until(() => there.calls("stop").length > 1);
  expect(stateOf(guri)).toBe("on");
  rmSync(join(there.root, "fail"));
  await until(() => stateOf(guri) === "asleep");
  expect(there.isOn(there.boxes()[0])).toBe(false);
  await wake(guri);
  rmSync(join(there.root, "boxes", there.boxes()[0]), { recursive: true });
  await until(() => stateOf(guri) === "asleep");
  close(guri);
});

test("one that was on when the gateway closed is stopped by the next one", async () => {
  const there = openContainers();
  const guri = turnOn(there);
  await wake(guri);
  close(guri);
  await guri.plugins.forget();
  const other = turnOn(there, { idle_seconds: 0.3 }, guri.dir);
  await readMachines(other);
  expect(stateOf(other)).toBe("on");
  await until(() => stateOf(other) === "asleep");
  expect(there.calls("stop")).toHaveLength(1);
  close(other);
});

test("where the user of the image is root, what is of an agent runs as another one, which gets the home once", async () => {
  const there = openContainers();
  there.add("id", '#!/bin/sh\n[ "$2" = node ] && echo 1000 || echo 0\n');
  there.add("chown", `#!/bin/sh\necho "$*" >> "${there.root}/chowned"\n`);
  const guri = turnOn(there);
  expect(await runs(guri, 'echo "$HOME"')).toMatch(/\/boxes\/guri-[0-9a-f]+\/home$/);
  await runs(guri, "true");
  const [first, ...rest] = there.calls("exec");
  expect(first).not.toContain("-u");
  expect(rest.map((call) => call[call.indexOf("-u") + 1])).toEqual(["node", "node"]);
  expect(readFileSync(join(there.root, "chowned"), "utf8").split("\n").filter((line) => line.endsWith("/home"))).toHaveLength(1);
  close(guri);
});

test("a container where an agent ran as root before is kept, and the page of the computers says it is not trusted", async () => {
  const there = openContainers();
  there.add("id", '#!/bin/sh\nmkdir -p "$HOME/workspace"\n[ "$2" = node ] && echo 1000 || echo 0\n');
  there.add("chown", "#!/bin/sh\n");
  const guri = turnOn(there);
  await runs(guri, "true");
  const page = JSON.stringify(await guri.call("GET /settings", {}, { person: "emilia" }));
  expect(page).toContain("@guri in ");
  expect(page).toContain("ran an agent as root before, and what that one changed can still read the keys that are used there");
  expect(there.boxes()).toHaveLength(1);
  close(guri);
});

test("a turn runs whole in the container, goes on while the gateway is closed, and ends when somebody stops it", async () => {
  const there = openContainers();
  const guri = turnOn(there);
  await wake(guri);
  provider.answers = [[["bash", { command: "echo x >> times; sleep 1.5; cat times" }]]];
  guri.send("@guri run it", { channel: guri.channelId("terminal"), author: "emilia" });
  const times = join(there.root, "boxes", there.boxes()[0], "home", "workspace", "times");
  await until(() => existsSync(times));
  expect(there.calls("exec").filter((call) => call.join().includes("in-machine.js"))).toHaveLength(1);
  await guri.stop();
  close(guri);
  await guri.plugins.forget();

  const other = turnOn(there, {}, guri.dir);
  provider.answers = ["done"];
  other.pump();
  await settle(other);
  expect(other.find("m.content ->> '$.text' IS NOT NULL").at(-1).content.text).toBe("done");
  expect(provider.requests.at(-1).messages.at(-1).content[0].content).toBe("x");

  const command = `sleep 72.${process.pid}`;
  const running = () => Bun.spawnSync(["pgrep", "-f", command]).stdout.toString();
  provider.answers = [[["bash", { command }]]];
  const said = say(other, "@guri run it");
  await until(running);
  await other.call("DELETE /channels/:channel/turn", { channel: "terminal" }, { person: "emilia" });
  expect(await said).toBe("emilia stopped guri.");
  await until(() => !running());
  close(other);
}, 20_000);
