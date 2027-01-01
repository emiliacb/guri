/** The systemd of a person without systemd: programs with the names of its own, for the PATH of a guri. They keep what they know in files beside them, and open the service as its unit says. */
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "./folders.js";

const CODE = `#!${process.execPath}
const { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const at = (name) => __dirname + "/" + name;
const [name, words] = [process.argv[1].split("/").at(-1), process.argv.slice(2)];
const read = (name) => existsSync(at(name)) ? readFileSync(at(name), "utf8") : "";
appendFileSync(at("asked"), [name, ...words].join(" ") + "\\n");
if (existsSync(at(name + ".fails"))) process.exit(1);
if (name === "systemd-notify") writeFileSync(at("status"), words[0].replace("--status=", ""));
if (name !== "systemctl") process.exit(0);
const isAlive = () => { try { return process.kill(Number(read("pid")) || -99999999, 0); } catch { return false; } };
const [what, which] = words.slice(1);
if (what === "enable") writeFileSync(at("unit"), which);
if (what === "disable") rmSync(at("unit"), { force: true });
if (what === "show") console.log(read("status"));
if (what === "is-active") process.exit(isAlive() ? 0 : 3);
if (what === "restart") {
  if (isAlive()) process.kill(Number(read("pid")));
  rmSync(at("status"), { force: true });
  const [, line] = readFileSync(read("unit"), "utf8").match(/^ExecStart=:(.*)$/m);
  const command = line.match(/"(?:[^"\\\\]|\\\\.)*"/g).map((word) => JSON.parse(word).replaceAll("%%", "%"));
  const service = Bun.spawn(command, { env: { ...process.env, GURI_STAYS: "1" }, stdio: ["ignore", "ignore", "ignore"], detached: true });
  writeFileSync(at("pid"), String(service.pid));
  service.unref();
}
process.exit(0);
`;

/** @param {string[]} [fails] the programs of it that do nothing and say that it went wrong */
export function openSystemd(fails = []) {
  const folder = newFolder();
  for (const name of ["systemctl", "loginctl", "systemd-notify"]) {
    writeFileSync(join(folder, name), CODE);
    chmodSync(join(folder, name), 0o755);
  }
  for (const name of fails) writeFileSync(join(folder, `${name}.fails`), "");
  const read = (name) => existsSync(join(folder, name)) ? readFileSync(join(folder, name), "utf8") : "";
  return {
    folder,
    asked: () => read("asked"),
    /** The file of the service that is enabled, or nothing. */
    unit: () => read("unit"),
    isOn: () => { try { return process.kill(Number(read("pid")) || -99999999, 0); } catch { return false; } },
    kill() { try { process.kill(Number(read("pid")) || -99999999, "SIGKILL"); } catch {} },
  };
}
