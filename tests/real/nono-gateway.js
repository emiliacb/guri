/** A gateway of its own for tests/real/nono.test.js, which kills it: it needs the folder of its data, how long a turn goes on alone, the folder of nono and what to do. */
import { join } from "node:path";
import { startWork } from "../../src/gateway.js";
import { RELEASE } from "../../src/nono.js";
import { REAL } from "../nono.js";
import { addPlugin, createGuri, provider, settle } from "../setup.js";

const [dir, ms, nono, command] = process.argv.slice(2);
Object.assign(RELEASE, REAL, { dir: nono, writable: [] });
addPlugin(dir, "claude", "export const answer = (request, who) => globalThis.answerForTests(request, who);", { "provider/claude/ask": { function: "answer", help: "answers", models: ["sonnet"] } });
const guri = createGuri(dir);
guri.saveConfig(guri.config = { ...guri.config, plugins: { nono: {} }, defaults: { ...guri.config.defaults, in_machine: "agent", host: "nono" } });
guri.readPaths();
(await guri.plugins.load("nono")).ALONE.ms = Number(ms);
await guri.call("host/nono/missing");
if (command) {
  provider.answers = [[["bash", { command }]]];
  await guri.call("POST /messages", { channel: "terminal", text: "@guri run it", host: "nono" }, { person: "emilia" });
} else {
  provider.answers = ["done"];
  await startWork(guri);
}
await settle(guri);
console.log(`read ${JSON.stringify(provider.requests.at(-1).messages.at(-1).content)}`);
await Bun.write(join(dir, "read"), JSON.stringify(provider.requests.at(-1).messages.at(-1).content));
setInterval(() => {}, 1_000);
