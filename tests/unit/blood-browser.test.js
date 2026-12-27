import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { addPlugin, close, createData, createGuri, provider, say } from "../setup.js";

let guri, ran;

beforeEach(() => {
  ran = [];
  const dir = createData();
  addPlugin(dir, "far", "export const run = (program) => globalThis.runForTests(program);", { "program/run": "run" });
  guri = createGuri(dir);
});
afterEach(() => close(guri));

function answer(result) {
  globalThis.runForTests = (program) => (ran.push(program), { output: "", errors: "", code: 0, ...result });
}

const open = (input) => guri.call("browser/open", input, { bot: "guri", tool: true, starter: "emilia", channel: guri.enter("guri/emilia", "emilia") });

test("a page is read as Markdown where the commands of the bot run, with its home", async () => {
  answer({ output: "# Example\n" });
  expect(await open({ url: "https://example.com" })).toBe("# Example");
  const [{ command, input, home, seconds }] = ran;
  expect(command.at(-1)).toBe("https://example.com");
  expect(command[2]).not.toContain("example.com"); // the address is never a part of the script
  expect(input).toBe("/markdown\n/quit\n");
  expect(home).toBeUndefined(); // in an empty one it would be installed each time
  expect(seconds).toBe(300);
});

test("the steps run in order, and a bot can use it", async () => {
  answer({ output: "Welcome" });
  provider.answers = [[["call", { path: "browser/open", input: JSON.stringify({ url: "http://example.com/in", steps: ["/click #add", "/markdown"] }) }]], "done"];
  await say(guri, "@guri sign in");
  expect(ran[0].input).toBe("/click #add\n/markdown\n/quit\n");
});

test("only the start of a long page gets to the bot, and it says how to read the rest", async () => {
  answer({ output: `start${"x".repeat(30_000)}` });
  const text = await open({ url: "https://example.com" });
  expect(text).toStartWith("startxxx");
  expect(text).toContain("[cut: ask for a part");
  expect(text.length).toBeLessThan(20_200);
});

test("what goes wrong is said", async () => {
  answer({ output: "no program for this machine", code: 1 });
  expect(await open({ url: "https://example.com" })).toBe("no program for this machine\n[ended with code 1]");
  answer({ code: undefined, stopped: 300 });
  expect(await open({ url: "https://example.com" })).toBe("[stopped after 300 s]");
  ran = [];
  await expect(open({ url: "--help" })).rejects.toThrow("whole address");
  await expect(open({ url: "file:///etc/passwd" })).rejects.toThrow("whole address");
  expect(ran).toEqual([]);
});

/** The script of the plugin, for real, with a false curl whose installer writes a false browser: nothing is downloaded. */
async function machine({ installer, browser = 'printf "%s\\n" "$@"; cat' }) {
  const home = newFolder();
  const bin = join(home, "stubs");
  mkdirSync(bin);
  const fake = `#!/bin/sh\n${browser}\n`;
  writeFileSync(join(home, "fake"), fake);
  writeFileSync(join(bin, "curl"), `#!/bin/sh\necho "$@" >> "$HOME/fetched"\ncat <<'END'\n${installer ?? 'echo "$@" > "$HOME/asked"; mkdir -p "$HOME/.local/bin"; cp "$HOME/fake" "$HOME/.local/bin/blood-browser"; chmod +x "$HOME/.local/bin/blood-browser"; echo installed-noise'}\nEND\n`);
  chmodSync(join(bin, "curl"), 0o755);
  globalThis.runForTests = async ({ command, input }) => {
    const proc = Bun.spawn(command, { env: { HOME: home, PATH: `${bin}:/usr/bin:/bin` }, stdin: new Blob([input]), stdout: "pipe" });
    return { output: await new Response(proc.stdout).text(), errors: "", code: await proc.exited };
  };
  const read = (file) => existsSync(join(home, file)) ? readFileSync(join(home, file), "utf8") : "";
  return { read };
}

test("it is installed in the home only when it is missing, and the installer says nothing", async () => {
  const { read } = await machine({});
  const first = await open({ url: "https://example.com/a?b=1&c=$(id)" });
  expect(first).toBe("agent\n--no-llm\n--url\nhttps://example.com/a?b=1&c=$(id)\n/markdown\n/quit");
  expect(read("asked")).toMatch(/^--prefix \S+\/\.local --version v0\.1\.6\n$/);
  expect(await open({ url: "https://example.com" })).toContain("/markdown");
  expect(read("fetched").trim().split("\n")).toHaveLength(1);
});

test("a failed installation says why, in a few lines", async () => {
  await machine({ installer: 'i=0; while [ $i -lt 40 ]; do echo line $i; i=$((i+1)); done; echo "no AVX2" >&2; exit 1' });
  const said = await open({ url: "https://example.com" });
  expect(said).toStartWith("Blood Browser could not be installed:");
  expect(said).toContain("no AVX2");
  expect(said).toEndWith("[ended with code 1]");
  expect(said.split("\n").length).toBeLessThan(10);
});

test("the browser can write more than what is read, and its code stays", async () => {
  await machine({ browser: "head -c 100000 /dev/zero | tr '\\0' a; exit 5" });
  const said = await open({ url: "https://example.com" });
  expect(said).toContain("[cut: ask for a part");
  expect(said).toEndWith("[ended with code 5]");
});
