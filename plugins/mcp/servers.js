/**
 * Which MCP servers there are, whose each one is, and who can add what. They are in mcp.json, in the folder of the data, without any secret.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Fatal } from "guri";

const NAME = /^[a-z0-9_-]{1,40}$/;
const MAX_SECONDS = 3_600;
const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** @typedef {{ person: string, name: string, command: string[], env?: Record<string, string>, seconds?: number }} Server `seconds` is how long one of its tools can take */

const fileOf = (dir) => join(dir, "mcp.json");
/** @returns {Server[]} */
const read = (dir) => existsSync(fileOf(dir)) ? JSON.parse(readFileSync(fileOf(dir), "utf8")) : [];
function write(dir, servers) {
  writeFileSync(`${fileOf(dir)}.new`, `${JSON.stringify(servers, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${fileOf(dir)}.new`, fileOf(dir));
}

export const serversOf = (dir, person) => read(dir).filter((server) => server.person === person);
export const keep = (dir, server) => write(dir, [...read(dir), server]);
export const forget = (dir, { person, name }) => write(dir, read(dir).filter((server) => server.person !== person || server.name !== name));

/** A server of who asks. The ones of others are as if they were not there. */
export function find(dir, person, name) {
  const mine = serversOf(dir, person);
  const found = mine.find((server) => server.name === name);
  if (!found) throw new Fatal(`${person} has no MCP server called ${name}. ${mine.length ? `There is ${mine.map((server) => server.name).join(", ")}` : "There is none"}`, 404);
  return found;
}

/**
 * The person who asks. A task that a bot gives has no person behind, and nobody's servers.
 * @param {boolean} [changing] then it is not enough that a routine of theirs asks
 */
export function personOf({ person, tool, work }, changing = false) {
  const asked = tool && work.rows.find((row) => row.asks);
  if (tool && !asked?.person) throw new Fatal("an MCP server is only used for the person who added it, and here it was a bot who asked");
  if (changing && asked?.content.routine) throw new Fatal("a routine cannot add or remove an MCP server: its person has to ask for it");
  return person;
}

/**
 * Whether what is only for this computer can be added: a program runs here, as who opened the gateway, so it is for the owner. When a
 * plugin runs the commands of the bots somewhere else they are not trusted with this computer, and then the owner has to do it without them.
 */
export async function needsThisComputer(who, what) {
  if (who.person !== who.owner) throw new Fatal(`${what} is on the computer of the gateway, so only ${who.owner} can add it`, 403);
  if (!who.tool) return;
  const { paths } = await who.call("GET /paths", { under: "program/run" });
  if (paths.some(({ plugin }) => plugin)) throw new Fatal(`${what} is on the computer of the gateway, and the bots work in another one, so no bot can add it. ${who.owner} can, from a script, with POST /mcp/servers`, 403);
}

/** @returns {Server} what was asked for, once it is sure that it can be one */
export async function check({ name, command, env = {}, seconds }, who) {
  const person = personOf(who, true);
  if (!NAME.test(name)) throw new Fatal("the name of a server can only have lowercase letters, numbers, - and _, and up to 40", 400);
  if (serversOf(who.dir, person).some((server) => server.name === name)) throw new Fatal(`${person} already has a server called ${name}. Remove it first to change it`, 409);
  if (!Array.isArray(command) || !command.length || !command.every((word) => word && typeof word === "string")) throw new Fatal('command has to be a list with the program and each of its arguments, like ["npx", "-y", "a-package@1.2.3"]', 400);
  if (typeof env !== "object" || !Object.entries(env).every(([variable, value]) => VARIABLE.test(variable) && typeof value === "string")) throw new Fatal('env has to be an object with texts, like {"REGION": "eu"}', 400);
  if (seconds !== undefined && !(seconds >= 1 && seconds <= MAX_SECONDS)) throw new Fatal(`seconds goes from 1 to ${MAX_SECONDS}`, 400);
  await needsThisComputer(who, "a program");
  return { person, name, command, env, seconds: seconds && Number(seconds) };
}
