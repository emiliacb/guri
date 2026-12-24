/** A guri with its data in a temporary folder, and a model that says what each test wants. It never uses a real account, key or port. */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "../src/gateway.js";
import { Guri } from "../src/guri.js";

export const ROOT = join(import.meta.dir, "..");
export const PORT = 20_000 + (process.pid % 20_000); // so two runs do not get in the way
export const PASSWORD = "secret";

/** What the bots were asked, and what they answer next: a text, or calls like [["bash", { command: "ls" }]]. Without more answers they say "ok". */
export const model = { requests: [], answers: [] };
let calls = 0;

globalThis.answerForTests = async (request) => {
  model.requests.push(structuredClone(request));
  const next = model.answers.shift() ?? "ok";
  if (next instanceof Error) throw next;
  if (typeof next === "string") return { content: [{ type: "text", text: next }], stop: "end_turn" };
  return { content: next.map(([name, input]) => ({ type: "tool_use", id: `call_${++calls}`, name, input })), stop: "tool_use" };
};

export function addPlugin(dir, name, code, manifest) {
  mkdirSync(join(dir, "plugins", name), { recursive: true });
  writeFileSync(join(dir, "plugins", name, `${name}.js`), code);
  writeFileSync(join(dir, "plugins", name, "plugin.json"), JSON.stringify(manifest));
}

/** A folder where the plugins claude and wui are replaced, as anybody can do. */
export function createData() {
  const dir = mkdtempSync(join(tmpdir(), "guri-test-"));
  addPlugin(dir, "claude", "export const answer = (request) => globalThis.answerForTests(request); export const readAccount = (text) => { if (!text.startsWith('token-')) throw new Error('that is not a token'); return text.trim(); };", { secrets: ["SECRET_FOR_TESTS"], models: { sonnet: { function: "answer" }, mine: { function: "answer", personal: true, account: { title: "Mine", command: "get a token" } } } });
  cpSync(join(ROOT, "plugins", "wui"), join(dir, "plugins", "wui"), { recursive: true });
  const wui = join(dir, "plugins", "wui", "wui.js");
  writeFileSync(wui, readFileSync(wui, "utf8").replace("4821", String(PORT)));
  return dir;
}

const hash = await Bun.password.hash(PASSWORD, { algorithm: "bcrypt", cost: 4 });

/** With emilia, who is the owner, and ana, both in #terminal. */
export function createGuri(dir = createData()) {
  Object.assign(model, { requests: [], answers: [] });
  const guri = new Guri(dir);
  guri.channelId("terminal");
  for (const name of ["emilia", "ana"]) {
    if (!guri.agent(name)) guri.saveAgent({ name, model: null, password: hash });
    guri.join("terminal", name);
  }
  return guri;
}

export function close(guri) {
  guri.db.close();
  guri.lock.close();
}

/** Opens the socket that the screens use. */
export function createGateway() {
  const guri = createGuri();
  serve(guri, join(guri.dir, "guri.sock"));
  return guri;
}

export async function settle(guri) {
  for (let i = 0; i < 40; i++) {
    await Promise.all(guri.jobs.values());
    await Bun.sleep(1);
  }
}

/** Writes in a channel and waits for the bots. @returns {Promise<string>} the last message there */
export async function say(guri, text, channel = "terminal", author = "emilia") {
  const id = guri.enter(channel, author);
  guri.send(text, { channel: id, author });
  await settle(guri);
  return guri.find("c.id = ? AND m.content ->> '$.text' IS NOT NULL", id).at(-1).content.text;
}

/** What the model read in its last request. */
export const lastRead = () => JSON.stringify(model.requests.at(-1).messages);

/** @returns {Promise<any>} what check returns, when it is not false anymore */
export async function until(check, what = String(check), ms = 3_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(20)) {
    const found = await check();
    if (found) return found;
  }
  throw new Error(`it did not happen: ${what}`);
}
