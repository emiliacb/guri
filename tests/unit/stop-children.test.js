import { expect, spyOn, test } from "bun:test";
import { runProgram } from "../../src/gateway.js";
import { newFolder } from "../folders.js";
import { until } from "../setup.js";

test("stopping a command leaves no child, also one that the first kill did not reach", async () => {
  const own = `83.${String(process.pid).padStart(6, "0")}`;
  const alive = () => Bun.spawnSync(["pgrep", "-f", `^sleep ${own}`]).stdout.toString();
  const real = process.kill.bind(process);
  const spy = spyOn(process, "kill").mockImplementationOnce((pid, signal) => real(-pid, signal)); // only the shell, as when macOS misses a child that is starting
  try {
    const stop = new AbortController();
    const ended = runProgram({ command: ["/bin/bash", "-c", `sleep ${own} & wait`], seconds: 60 }, { folder: newFolder(), secrets: [], signal: stop.signal });
    await until(alive);
    stop.abort();
    await until(() => !alive());
    expect((await ended).stopped).toBeUndefined();
  } finally {
    spy.mockRestore();
    Bun.spawnSync(["pkill", "-KILL", "-f", `^sleep ${own}`]);
  }
});
