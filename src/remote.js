/**
 * The calls to the model of an agent that runs in its machine leave from there. The gateway still builds each one, saves what it answers and runs the
 * tools: the machine only does the request, with the key in the input of the program that does it, so the key is never in a file or a command of it.
 */
import { askedIn } from "./turns.js";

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

/**
 * Whether the key of the owner can go into the machine of a turn. Any command that runs there could read it, so only where nobody else can write to
 * the agent, and only if nothing there was written by another person or from another service.
 */
function isOnlyOwner(guri, channel, rows, who) {
  const owner = guri.owner();
  if ((who.starter ?? who.person) !== owner) return false;
  const places = guri.channelPath(channel).split("/").map((_, i, names) => names.slice(0, i + 1).join("/"));
  const canWrite = (name) => places.every((one) => !guri.isPrivate(one) || guri.isIn(name, one));
  if (guri.agents().some(({ name, model }) => !model && name !== owner && canWrite(name))) return false;
  // What another service started can still run in the machine of a later turn, so one message from there in the channel is enough, also in what opened a chat.
  if (guri.find("m.channel = ? AND m.content ->> '$.via.bridge' IS NOT NULL", channel).length) return false;
  const first = guri.find("m.id = (SELECT MIN(id) FROM messages WHERE channel = ?)", channel);
  const causes = [...first, askedIn(rows)].flatMap((message) => [message, ...guri.attention.causesOf(message)]);
  return [...rows, ...causes].every(({ author, content }) => !content.via && (author === owner || Boolean(guri.agent(author)?.model)));
}

/**
 * What makes a request to a model from the machine of an agent, or nothing if it has to leave from the gateway: the agent does not run whole in a
 * machine, its machine is not on, or the key of the owner cannot go there.
 * @param {import("./guri.js").Guri} guri
 * @returns {Promise<((request: { url: string, headers: object, body: string }) => Promise<{ status: number, body: string }>) | undefined>}
 */
export async function senderFor(guri, channel, rows, who) {
  if (guri.setting("in_machine", guri.channelPath(channel)) !== "agent" || !isOnlyOwner(guri, channel, rows, who) || !await guri.hosts.awake(who)) return;

  return async ({ url, headers, body }) => {
    const run = async (command, input) => {
      const { output, errors, code, stopped } = await guri.call("program/run", { command, input, seconds: guri.setting("api_seconds", guri.channelPath(channel)), maxChars: ANSWER_CHARS }, who);
      if (code !== 0) throw new Error(`the model could not be asked from the machine: ${stopped ? "it took too long" : errors.trim().slice(-300)}`);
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
      return JSON.parse(await run(["node", "-e", SCRIPT], JSON.stringify({ url, headers, file, body: file ? undefined : body })));
    } finally {
      if (file) await guri.call("program/run", { command: ["rm", "-f", file], seconds: 30 }, { ...who, signal: undefined }).catch(() => {});
    }
  };
}
