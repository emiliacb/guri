import { expect, test } from "bun:test";
import { runProgram } from "../../src/gateway.js";
import { newFolder } from "../folders.js";
import { until } from "../setup.js";

const folder = newFolder();

test("stopping a command that is starting its children leaves none", async () => {
  // In macOS most of the times one of them is left if they are killed only once.
  const own = `83.${String(process.pid).padStart(6, "0")}`;
  const alive = () => Bun.spawnSync(["pgrep", "-f", `^sleep ${own}`]).stdout.toString();
  try {
    for (let i = 0; i < 8; i++) {
      const stop = new AbortController();
      const ended = runProgram({ command: ["/bin/bash", "-c", `for i in {1..100}; do sleep ${own} & done; wait`], seconds: 60 }, { folder, secrets: [], signal: stop.signal });
      await until(alive);
      stop.abort();
      await until(() => !alive());
      expect((await ended).stopped).toBeUndefined();
    }
  } finally { Bun.spawnSync(["pkill", "-KILL", "-f", `^sleep ${own}`]); }
}, 30_000);
