import { afterAll, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT, chatWith, close, createData, createGuri, newPort, provider, say, until } from "../setup.js";

const FAKE = join(ROOT, "tests", "mcp-program.js");
const call = (path, input = {}) => ["call", { path, input: JSON.stringify(input) }];
const opened = [];
/** The address of a program of tests/mcp-program.js, which answers there. */
function overHttp(how) {
  const proc = Bun.spawn([process.execPath, FAKE, how], { stdin: "pipe", stdout: "pipe" });
  const waiting = new Map();
  void (async () => {
    let rest = "";
    for await (const chunk of proc.stdout.pipeThrough(new TextDecoderStream())) {
      const lines = (rest + chunk).split("\n");
      rest = lines.pop();
      for (const line of lines) waiting.get(JSON.parse(line).id)?.(Response.json(JSON.parse(line)));
    }
  })();
  const server = Bun.serve({ hostname: "127.0.0.1", port: newPort(), async fetch(request) {
    if (request.method !== "POST") return new Response(null, { status: 405 });
    const message = await request.json();
    const { promise, resolve: answer } = Promise.withResolvers();
    if (message.id === undefined) answer(new Response(null, { status: 202 }));
    else waiting.set(message.id, answer);
    proc.stdin.write(`${JSON.stringify(message)}\n`);
    proc.stdin.flush();
    return promise;
  } });
  opened.push(() => { server.stop(true); proc.kill(); });
  return server.url.href;
}
const emilia = { person: "emilia" };

const guri = createGuri();
afterAll(async () => {
  for (const { name } of (await guri.call("GET /mcp/servers", {}, emilia)).servers) await guri.call("DELETE /mcp/servers/:server", { server: name }, emilia);
  for (const end of opened) end();
  close(guri);
});
let names = 0;
/** Adds one for emilia. @returns {Promise<string>} its name */
async function add(how, more = {}) {
  const name = `${how}-${++names}`;
  await guri.call("POST /mcp/servers", { name, url: overHttp(how), ...more }, emilia);
  return name;
}
const run = async (server, tool, input = {}, who = emilia) => (await guri.call("POST /mcp/servers/:server/tools/:tool", { server, tool, input }, who)).text;
const toolsOf = async (server, input = {}, who = emilia) => (await guri.call("GET /mcp/servers/:server/tools", { server, ...input }, who)).text;
/** What the bot got from the calls that it made. */
async function results(calls, { text = "@guri do it", person = "emilia" } = {}) {
  provider.answers = [calls, "done"];
  await say(guri, text, "terminal", person);
  return provider.requests.at(-1).messages.at(-1).content.map(({ content }) => content);
}

test("the prompt of the bots has little of it, and the SDK is not loaded without servers", async () => {
  const lines = [...guri.paths.values()].filter(({ plugin, by }) => plugin === "mcp" && by?.includes("bot")).map(({ path, call }) => `"${path}" ${call}`).join(" ");
  expect(lines.length).toBeLessThan(700);
  const other = createGuri();
  const script = `import { Guri } from "${ROOT}/src/guri.js"; const guri = new Guri("${createData()}"); await (await guri.plugins.functionOf("mcp", "list"))({}, { person: "emilia", dir: guri.dir }); console.log(Object.keys(require.cache).filter((path) => path.includes("plugins/mcp/")).map((path) => path.split("/").at(-1)).sort().join());`;
  expect(Bun.spawnSync([process.execPath, "-e", script]).stdout.toString().trim()).not.toContain("sdk.js");
  expect(existsSync(join(other.dir, "mcp.json"))).toBe(false);
  close(other);
});

test("one with many tools gives their names, and each one apart", async () => {
  const server = await add("many");
  const all = await toolsOf(server);
  expect(all.length).toBeLessThan(26_000);
  expect(all).toContain("tool_7: Does the thing 7. More words.");
  expect(all).not.toContain("input: ");
  expect(await toolsOf(server, { tool: "tool_7" })).toContain('input: {"type":"object","properties":{}}');
  expect((await toolsOf(server, { words: "tool_19" })).match(/^tool_/gm)).toHaveLength(11);
  await expect(toolsOf(server, { tool: "nothing" })).rejects.toThrow("has no tool called nothing");
});

test("the answers are text, with a limit, and an error of the tool is one", async () => {
  const server = await add("good");
  expect(await run(server, "mixed")).toEndWith("a cat\n[image that you cannot see, image/png]\ninside");
  for (const one of [server, await add("new")]) {
    await toolsOf(one); // from then on the SDK knows what its results have to be
    expect(await run(one, "numbers")).toEndWith('{"total":3}');
  }
  const big = await run(server, "big");
  expect(big.length).toBeLessThan(25_300);
  expect(big).toEndWith("[cut: 75000 more characters]");
  await expect(run(server, "fail")).rejects.toThrow(/it failed. \[What fail .*\]\nno such city/);
  expect(await run(server, "echo", { said: "still here" })).toContain("still here");
});

test("a person who stops the bot does not wait for a tool that hangs", async () => {
  const server = await add("good");
  provider.answers = [[call("POST /mcp/servers/:server/tools/:tool", { server, tool: "hang" })], "done"];
  const id = guri.enter("terminal", "emilia");
  guri.send("@guri wait for it", { channel: id, author: "emilia" });
  await until(() => [...guri.turns.values()][0]?.work.type === "tool");
  await Bun.sleep(100);
  await guri.call("DELETE /channels/:channel/turn", { channel: "terminal" }, emilia);
  await until(() => !guri.turns.size);
  expect(guri.find("c.id = ? AND m.content ->> '$.text' <> ''", id).at(-1).content.text).toBe("emilia stopped guri.");
  expect(await run(server, "echo", { said: "fine" })).toContain("you said fine");
});

test("only its person uses a server, and only the owner adds an address of this computer", async () => {
  const server = await add("good");
  const ana = { person: "ana" };
  expect((await guri.call("GET /mcp/servers", {}, ana)).servers).toEqual([]);
  await expect(toolsOf(server, {}, ana)).rejects.toMatchObject({ status: 404 });
  await expect(run(server, "echo", {}, ana)).rejects.toMatchObject({ status: 404 });
  await expect(guri.call("DELETE /mcp/servers/:server", { server }, ana)).rejects.toMatchObject({ status: 404 });
  await expect(guri.call("POST /mcp/servers", { name: "mine", url: "http://127.0.0.1:1/mcp" }, ana)).rejects.toMatchObject({ status: 403 });
  const [used, added] = await results([call("POST /mcp/servers/:server/tools/:tool", { server, tool: "echo" }), call("POST /mcp/servers", { name: "mine", url: "http://127.0.0.1:1/mcp" })], { person: "ana" });
  expect(used).toContain("ana has no MCP server");
  expect(added).toContain("only emilia can add it");
});

test("who is not the owner anymore cannot use a server of this computer, and can again as the owner", async () => {
  const server = await add("good");
  expect(await run(server, "echo", { said: "x" })).toContain("x");
  guri.people.handOver("ana");
  for (const go of [() => run(server, "echo"), () => toolsOf(server)]) await expect(go()).rejects.toThrow("only ana can use it");
  guri.people.handOver("emilia");
  expect(await run(server, "echo", { said: "x" })).toContain("x");
});

test("a chat and a routine use the servers of their person, and do not add or remove one", async () => {
  const server = await add("good");
  const uses = call("POST /mcp/servers/:server/tools/:tool", { server, tool: "echo", input: { said: "x" } });
  const all = [uses, call("POST /mcp/servers", { name: "more", url: "https://example.com/mcp" }), call("DELETE /mcp/servers/:server", { server })];
  const check = async () => {
    const given = await until(() => provider.requests.map(({ messages }) => messages.at(-1).content).find((content) => Array.isArray(content) && content.length === all.length));
    expect(given.map(({ content }) => content)).toEqual([expect.stringContaining("you said x"), ...Array(2).fill(expect.stringContaining("only its person can add or remove"))]);
    provider.requests = [];
  };
  provider.answers = [[chatWith({ goal: "it is used", text: "use it", name: "chat" })], "sent"];
  provider.at = { "guri/emilia/chat": [all, "done"] };
  await say(guri, "give yourself a chat", "@guri");
  await check();

  provider.answers = [all, "done"];
  guri.dispatch({ channel: guri.enter("terminal", "emilia"), author: "emilia", content: { text: "@guri use it", asked: 1 } });
  guri.pump();
  await check();
});

test("who gets the name of a person who was removed has none of their servers", async () => {
  const other = createGuri();
  const ana = { person: "ana" };
  const adds = () => other.call("POST /mcp/servers", { name: "mail", url: "https://1.1.1.1/mcp", key: "Authorization" }, ana); // it waits for its key, so nothing is asked
  const mine = async () => (await other.call("GET /mcp/servers", {}, ana)).servers.map(({ name }) => name);
  await adds();
  other.sessions.remove("ana", "emilia");
  await other.sessions.setPassword("ana", { password: "another one", code: other.sessions.invite("ana").code }, {});
  expect(await mine()).toEqual([]);
  await expect(other.call("DELETE /mcp/servers/:server", { server: "mail" }, ana)).rejects.toMatchObject({ status: 404 });
  await adds();
  expect(await mine()).toEqual(["mail"]);
  close(other);
});
