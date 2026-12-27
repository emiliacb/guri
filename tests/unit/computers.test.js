/** A computer of a person, over the port of a gateway, with the program of tests/containers.js. It never runs a real container. */
import { expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { openComputer } from "../../plugins/containers/computer.js";
import { runs } from "../boat.js";
import { openContainers } from "../containers.js";
import { newFolder } from "../folders.js";
import { close, createGateway, provider, say, until } from "../setup.js";

function openGateway() {
  const guri = createGateway();
  guri.config.plugins = { computers: {} };
  guri.saveConfig(guri.config);
  guri.readPaths();
  return guri;
}

const codeOf = async (guri, person = "emilia") => (await guri.call("POST /computers/codes", {}, { person })).code;
const mine = async (guri, person = "emilia") => (await guri.call("GET /computers", {}, { person })).options.find(({ type }) => type === "list")?.items ?? [];
const helps = async (guri) => (await mine(guri)).map(({ help }) => help).join();

/** What `guri computer` does. `folder` is its ~/.guri, and `asked` counts the times that it asked for a code. */
async function connect(guri, code, there = openContainers(), folder = newFolder()) {
  const computer = { there, folder, asked: 0, said: [] };
  computer.stop = await openComputer({
    url: guri.url, settings: { program: there.program }, plugins: { own: join(folder, "plugins") }, print: (text) => computer.said.push(text),
    openTerminal: () => ({ ask: async () => { computer.asked++; return code; }, close() {} }),
  });
  await until(async () => await helps(guri) === "Connected");
  return computer;
}

const tokenOf = ({ folder }) => {
  const [of] = readdirSync(join(folder, "computer"));
  return join(folder, "computer", of, "token.json");
};

test("a code adds a computer once, only for who asked for it, and it needs https", async () => {
  const guri = openGateway();
  const code = await codeOf(guri);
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
  close(guri);
});

test("five wrong codes end the one that there was", async () => {
  const guri = openGateway();
  const code = await codeOf(guri);
  for (let i = 0; i < 5; i++) await expect(guri.call("POST /computers", { code: "00000-00000", name: "x" })).rejects.toThrow("not valid");
  await expect(guri.call("POST /computers", { code, name: "x" })).rejects.toThrow("not valid");
  close(guri);
});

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
  close(guri);
}, 20_000);

test("when the connection is cut a command goes on, runs once, and what it said arrives", async () => {
  const guri = openGateway();
  const computer = await connect(guri, await codeOf(guri));
  const ran = runs(guri, "echo x >> times; sleep 1; cat times");
  const box = () => join(computer.there.root, "boxes", computer.there.boxes()[0] ?? "none", "home", "workspace", "times");
  await until(() => existsSync(box()));
  const { token } = JSON.parse(readFileSync(tokenOf(computer), "utf8"));
  const other = await guri.call("POST /computers/stream", { token, open: "another", jobs: ["none"] }); // takes the place of the connection
  await other.body.cancel().catch(() => {});
  expect(await ran.catch((error) => error.message)).toMatch(/^x$|It may have been done/);
  await until(async () => await helps(guri) === "Connected");
  expect(readFileSync(box(), "utf8")).toBe("x\n");
  computer.stop();
  close(guri);
}, 20_000);
