/** People have few /commands: a bot does the rest when they ask for it. */
import { expect, test } from "bun:test";
import { createGuri, provider, say } from "../setup.js";

/** A bot uses its tools, one after the other, when a person asks. @returns {Promise<string[]>} what each one returned */
async function does(guri, tools, { channel = "guri/emilia", person = "emilia" } = {}) {
  provider.answers = [tools.map(([name, input]) => [name, typeof input === "object" && name === "call" ? { path: input.path, input: JSON.stringify(input.input ?? {}) } : input]), "done"];
  await say(guri, "@guri please", channel, person);
  return provider.requests.at(-1).messages.at(-1).content.filter(({ type }) => type === "tool_result").map(({ content }) => content);
}
const uses = (path, input) => ["call", { path, input }];
const colorOf = (guri, name) => guri.agents().find((one) => one.name === name).color;

test("there are few commands, and the others say what to do without going to a bot", async () => {
  const guri = createGuri();
  expect(guri.usable("person").map(({ slash }) => slash).join()).toBe("help,clear,compact,settings,quit");
  for (const name of ["agent", "profile", "color", "config", "join", "create", "channel", "rename", "status", "routine", "link", "unlink", "model", "invite", "password", "remove", "logout", "@guri", "nothing"]) {
    expect(await say(guri, `/${name} x`, "guri/emilia")).toBe(`Error: /${name} does not exist. Look in /settings, ask an agent for it in your own words, or write /help to see the commands`);
  }
  expect(await say(guri, "/settings people", "guri/emilia")).toBe("The settings do not open from here. Open them on a screen of guri"); // from a script or another service
  expect(provider.requests).toHaveLength(0);
  const help = await say(guri, "/help", "guri/emilia");
  expect(help.match(/^\/\w+/gm)).toEqual(["/help", "/clear", "/compact", "/settings", "/quit"]);
  expect(help).toContain("ask an agent in your own words");
});

test("a bot does what the other commands did", async () => {
  const guri = createGuri();
  const moved = [];
  guri.screens = () => [{ notice() {}, move: (id) => moved.push(id), join: (id) => moved.push(id) }];
  guri.create("open", "ana");
  await does(guri, [uses("POST /channels", { channel: "terminal/new trip" }), uses("PUT /channels/:channel/members/:name", { channel: "open" })]);
  expect([guri.exists("terminal/new trip"), guri.isIn("emilia", "open")]).toEqual([true, true]);

  await does(guri, [
    uses("PUT /statuses/:name", { name: "doing", key: "d", pinned: true, collapsed: true }), uses("PUT /statuses/:name", { name: "old" }),
    uses("PATCH /channels/:channel", { channel: "terminal/new trip", name: "trip", status: "doing", goal: "go", description: "far", deadline: "2030-01-31" }),
  ]);
  expect(guri.statuses().find(({ name }) => name === "doing")).toMatchObject({ key: "d", pinned: 1, collapsed: 1 });
  expect(guri.channelRows().find(({ path }) => path === "terminal/trip")).toMatchObject({ status: "doing", goal: "go", description: "far", deadline: "2030-01-31" });
  const [seen] = await does(guri, [uses("GET /channels"), uses("PUT /statuses/:name", { name: "old", remove: true }), uses("PUT /statuses/:name", { name: "doing", rename: "now" }), uses("PATCH /channels/:channel", { status: "now" })]);
  expect(seen).toContain("doing, key d, pinned, collapsed");
  expect(guri.statuses().map(({ name }) => name)).toEqual(expect.arrayContaining(["now"]));
  expect(guri.statuses().some(({ name }) => ["old", "doing"].includes(name))).toBe(false);
  expect(guri.agent("guri").status).toBe("now");

  await does(guri, [["agent", { name: "cook", model: "sonnet", profile: "You cook" }], ["profile", { name: "emilia", profile: "I like cats" }]]);
  expect([guri.agent("cook").profile, guri.agent("emilia").profile]).toEqual(["You cook", "I like cats"]);
  expect((await does(guri, [["config", {}]]))[0]).toContain("agents: ");

  const [made] = await does(guri, [uses("POST /routines", { first: "09:00", every: "1d", text: "check the mail" })]);
  const [listed] = await does(guri, [uses("POST /routines")]);
  expect(listed).toContain(made.split("\n")[0]);
  await does(guri, [uses("POST /routines", { stop: made.match(/routine (\d+)/)[1] })]);
  expect((await does(guri, [uses("POST /routines")]))[0]).toBe("You have no routines.");
});

test("a bot changes the color of the person who asks, and of nobody else", async () => {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  const [others, helpers] = ["ana", "helper"].map((name) => colorOf(guri, name));
  expect(await does(guri, [["color", { color: "red", name: "emilia" }], ["color", { color: "blue" }], ["color", { color: "red", name: "ana" }], ["color", { color: "red", name: "helper" }]]))
    .toEqual(["emilia is now #ff0000.", "guri is now #0000ff.", "Error: each one chooses the color of their own name", "Error: each one chooses the color of their own name"]);
  expect(["emilia", "guri", "ana", "helper"].map((name) => colorOf(guri, name))).toEqual(["#ff0000", "#0000ff", others, helpers]);
});

test("a bot that another bot asks cannot change the color of that one", async () => {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  const { run } = guri.paths.get("agent/color");
  expect(() => run({ color: "red", name: "helper" }, { tool: true, bot: "guri", person: "helper" })).toThrow("each one chooses");
});

test("a bot cannot link another service, or end it", async () => {
  const guri = createGuri();
  const answers = await does(guri, [["link", { bridge: "x" }], uses("POST /links", { bridge: "x", channel: "terminal" }), uses("DELETE /links/:bridge", { bridge: "x" })]);
  expect(answers[0]).toContain('"link" does not exist');
  for (const answer of answers.slice(1)) expect(answer).toStartWith("Error: path can be ");
  expect(provider.requests.at(-1).tools.map(({ name }) => name)).not.toContain("link");
});
