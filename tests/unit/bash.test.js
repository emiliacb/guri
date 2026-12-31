import { expect, test } from "bun:test";
import { commandOf } from "../../src/bash.js";

async function run(text) {
  const { command, env } = await commandOf({ channelPath: () => "", call: () => ({ env: { FOO: "bar" } }), setting: () => 0 }, text, {});
  const ran = Bun.spawnSync(command, { env: { PATH: process.env.PATH, ...env } });
  return { command, code: ran.exitCode, output: ran.stdout.toString() };
}

test("the text of a command is not in its arguments, and leaves nothing in its environment", async () => {
  const { command, output } = await run("echo \"made-up $FOO [${c:-}] [${GURI_COMMAND:-}]\"; env");
  expect(command.join(" ")).not.toContain("made-up");
  expect(output).toStartWith("made-up bar [] []\n");
  expect(output).not.toContain("GURI_COMMAND");
});

test("a command runs as it was written", async () => {
  expect(await run("cat <<'END'\n$HOME `a` \"b\" \\n\nEND\necho no >&2\n(exit 7) # the end")).toMatchObject({ code: 7, output: "$HOME `a` \"b\" \\n\nno\n" });
  expect((await run("if")).code).not.toBe(0);
});
