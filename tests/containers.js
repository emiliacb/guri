/** Containers for the plugin, without any real program: container-program.js says how. */
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TIMEOUT } from "./boat.js"; // which also keeps the real nono out of the tests
import { newFolder } from "./folders.js";
import { createData, createGuri } from "./setup.js";

export function openContainers() {
  const root = newFolder();
  for (const folder of ["bin", "boxes"]) mkdirSync(join(root, folder));
  const add = (name, code) => {
    writeFileSync(join(root, "bin", name), code);
    chmodSync(join(root, "bin", name), 0o755);
  };
  add("timeout", TIMEOUT);
  add("id", "#!/bin/sh\necho 1000\n"); // never root, so no test makes a user in this computer
  add("node", `#!/bin/bash\nexec "${process.execPath}" "$@"`);
  add("containers", `#!/bin/bash\nexec "${process.execPath}" "${join(import.meta.dir, "container-program.js")}" "${root}" "$@"`);
  return {
    root,
    add,
    program: join(root, "bin", "containers"),
    calls: (verb) => readFileSync(join(root, "calls"), "utf8").trim().split("\n").map((line) => JSON.parse(line)).filter(([first]) => !verb || first === verb),
    boxes: () => readdirSync(join(root, "boxes")),
    isOn: (name) => existsSync(join(root, "boxes", name, "on")),
    off: () => writeFileSync(join(root, "off"), ""),
    fail: (text) => writeFileSync(join(root, "fail"), text),
  };
}

/** A guri with the plugin on, and a second bot, helper. */
export function turnOn({ program }, options = {}, dir = createData()) {
  const guri = createGuri(dir);
  if (!guri.agent("helper")) guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.config.plugins = { containers: { program, ...options } };
  guri.config.defaults.bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  guri.readPaths();
  return guri;
}
