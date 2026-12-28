/**
 * The calls to the model of an agent that runs in its machine leave from there. The gateway still builds each one, saves what it answers and runs the
 * tools: the machine only does the request, with the key in the input of the program that does it, so the key is never in a file or a command of it.
 */
import { Fatal } from "./db.js";

const INPUT_CHARS = 1_000_000; // of what goes in at once: a service of machines takes a few megabytes
const ANSWER_CHARS = 10_000_000;

/** What node runs in the machine. Not with fetch, which gives up after five minutes, and it follows no redirect, which would take the key elsewhere. */
const SCRIPT = `
const fs = require("node:fs");
const { url, headers, body, file } = JSON.parse(fs.readFileSync(0, "utf8"));
const sent = file ? fs.readFileSync(file) : Buffer.from(body);
const request = require(url.startsWith("https:") ? "node:https" : "node:http").request(url, { method: "POST", headers: { ...headers, "content-length": sent.length } }, (response) => {
  const parts = [];
  response.on("data", (part) => parts.push(part)).on("end", () => process.stdout.write(JSON.stringify({ status: response.statusCode, body: Buffer.concat(parts).toString() })));
});
request.on("error", (error) => { process.stderr.write(error.message); process.exitCode = 1; });
request.end(sent);
`;

/** Runs the script with the flag that closes its debugger to a signal, if that node has it: the one of the computer of the gateway can be older. */
const NODE = 'f=--disable-sigusr1; node $f -e 0 2>/dev/null || f=; exec node $f -e "$1"';

/** By guri, the last message of each channel up to which all of it is of the owner, or false: a long channel is not read again in each step. */
const read = new WeakMap();

/**
 * Whether all that was said in a channel, what led to it and what it quotes, is of the owner or of agents, and none of it came from another service.
 * A model gets any of it, and what another service or person started can still run in the machine of a later turn.
 */
function isAllOfOwner(guri, channel, owner) {
  if (!read.has(guri)) read.set(guri, new Map());
  const channels = read.get(guri);
  let upTo = channels.get(channel) ?? 0;
  if (upTo === false) return false;
  const seen = new Set();
  const isOf = (message) => {
    for (const left = [message]; left.length;) {
      const one = left.pop();
      if (seen.has(one.id)) continue;
      seen.add(one.id);
      if (one.content.via || (one.person && one.author !== owner)) return false;
      if (one.content.quote) left.push(...guri.find("m.id = ?", one.content.quote));
      const [cause] = one.person ? [] : guri.attention.causesOf(one); // the ones before it come from this one
      if (cause) left.push(cause);
    }
    return true;
  };
  for (const message of guri.find("m.channel = ? AND m.id > ?", channel, upTo)) {
    if (!isOf(message)) return channels.set(channel, false) && false;
    upTo = message.id;
  }
  channels.set(channel, upTo);
  return true;
}

/**
 * Whether the key of the owner can go into the machine of a turn. Any command that runs there could read it, so only where nobody else can write to
 * the agent, and only if nothing there was written by another person or from another service.
 */
function isOnlyOwner(guri, channel, who) {
  const owner = guri.owner();
  if ((who.starter ?? who.person) !== owner) return false;
  const places = guri.channelPath(channel).split("/").map((_, i, names) => names.slice(0, i + 1).join("/"));
  const canWrite = (name) => places.every((one) => !guri.isPrivate(one) || guri.isIn(name, one));
  if (guri.agents().some(({ name, model }) => !model && name !== owner && canWrite(name))) return false;
  return isAllOfOwner(guri, channel, owner);
}

/**
 * What makes a request to a model from the machine of an agent, or nothing if it has to leave from the gateway: the agent does not run whole in a
 * machine, its machine is not on, or the key of the owner cannot go there.
 * @param {import("./guri.js").Guri} guri
 * @returns {Promise<((request: { url: string, headers: object, body: string }) => Promise<{ status: number, body: string }>) | undefined>}
 */
export async function senderFor(guri, channel, who) {
  if (guri.setting("in_machine", guri.channelPath(channel)) !== "agent" || !isOnlyOwner(guri, channel, who) || !await guri.hosts.awake(who)) return;

  return async ({ url, headers, body }) => {
    const run = async (command, input) => {
      const { output, errors, code, stopped } = await guri.call("program/run", { command, input, seconds: guri.setting("api_seconds", guri.channelPath(channel)), maxChars: ANSWER_CHARS, own: true }, who);
      // A request that took all its time would take it again, and each time is paid. A service of machines can give less than api_seconds.
      if (code !== 0) throw new (stopped && command[3] === "node" ? Fatal : Error)(`the model could not be asked from the machine: ${stopped ? "it took too long" : errors.trim().slice(-300)}`);
      return output;
    };
    // A long conversation goes in by parts to a file that only its user can read, without the key.
    const file = body.length > INPUT_CHARS ? `/tmp/guri-request-${crypto.randomUUID()}` : undefined;
    try {
      for (let at = 0, end; file && at < body.length; at = end) {
        end = at + INPUT_CHARS;
        if (body.codePointAt(end - 1) > 0xffff) end--; // half of a character would arrive as another one
        await run(["/bin/sh", "-c", `umask 077; cat >> ${file}`], body.slice(at, end));
      }
      return JSON.parse(await run(["/bin/sh", "-c", NODE, "node", SCRIPT], JSON.stringify({ url, headers, file, body: file ? undefined : body })));
    } finally {
      if (file) await guri.call("program/run", { command: ["rm", "-f", file], seconds: 30, own: true }, { ...who, signal: undefined }).catch(() => {});
    }
  };
}
