/**
 * Which MCP servers there are, whose each one is, and who can add what. They are in mcp.json, in the folder of the data, without any secret.
 */
import { join } from "node:path";
import { Fatal, readJson, writeWhole } from "guri";
import { isNear } from "./remote.js";

const NAME = /^[a-z0-9_-]{1,40}$/;
const MAX_SECONDS = 3_600;
const KEY = /^[A-Za-z_][A-Za-z0-9_-]{0,59}$/;
const LOOKS_SECRET = /^(sk|pk|gh[a-z]|github_pat|xox[a-z]|key|token|secret)[-_].*\d|[0-9a-f]{16}/i; // a bot could write the key itself instead of its name

/** `person` is the holder of who added it, which another user name does not change, and `removed` when who had it before lost their access: who has it after is somebody else. */
/** @typedef {{ person: string, removed?: number, name: string, url?: string, near?: boolean, seconds?: number, key?: string }} Server with `url`, and `near` if it was added for this computer or its network. `seconds` is how long one of its tools can take, and `key` the name of the header where its key goes */

export const NO_PROGRAM = "an MCP server that is a program cannot run on the computer of the gateway, only one with a url";

const fileOf = (dir) => join(dir, "mcp.json");
/** @returns {Server[]} */
const read = (dir) => readJson(fileOf(dir), []);
const write = (dir, servers) => writeWhole(fileOf(dir), `${JSON.stringify(servers, null, 2)}\n`, 0o600);

export const serversOf = (dir, person, removed) => read(dir).filter((server) => server.person === person && server.removed === removed);
/** @throws if its person has one with that name, which can have been added while this one was checked */
export function keep(dir, server) {
  const { person, removed, name } = server;
  if (serversOf(dir, person, removed).some((one) => one.name === name)) throw new Fatal(`there is already a server called ${name}. Remove it first to change it`, 409);
  write(dir, [...read(dir), server]);
}
export const forget = (dir, { person, removed, name }) => write(dir, read(dir).filter((server) => server.person !== person || server.removed !== removed || server.name !== name));

/** Takes away the ones of everybody else. */
export const keepOnly = (dir, person) => write(dir, serversOf(dir, person));

/** A server of who asks. The ones of others are as if they were not there. */
export function find({ dir, holder, removed }, person, name) {
  const mine = serversOf(dir, holder, removed);
  const found = mine.find((server) => server.name === name);
  if (!found) throw new Fatal(`${person} has no MCP server called ${name}. ${mine.length ? `There is ${mine.map((server) => server.name).join(", ")}` : "There is none"}`, 404);
  return found;
}

/**
 * The person whose servers these are: who asked first, also when an agent gave the work to another one.
 * @param {boolean} [changing] then that person has to ask for it in this turn
 */
export function personOf({ person, starter, tool, asked }, changing = false) {
  if (!tool) return person;
  if (!starter) throw new Fatal("an MCP server is only used for the person who added it, and no person asked for this");
  if (changing && asked !== "person") throw new Fatal("only its person can add or remove an MCP server, and they have to ask for it here");
  return starter;
}

/** An address of this computer or its network is for the owner, and never for a bot. */
function needsThisComputer(who, what) {
  if (who.person !== who.owner) throw new Fatal(`${what} is on the computer of the gateway, so only ${who.owner} can add it`, 403);
  if (who.tool) throw new Fatal(`${what} is on the computer of the gateway, and you work in another one, so you cannot add it. ${who.owner} can, from a script, with POST /mcp/servers`, 403);
}

/** The address of a server, which stays in the messages and in mcp.json: it cannot have a secret. */
async function checkUrl(text, who) {
  const url = URL.parse(text);
  if (!url || !/^https?:$/.test(url.protocol)) throw new Fatal("url has to be an address like https://example.com/mcp", 400);
  if (url.username || url.password || [...url.searchParams.keys()].some((name) => /key|token|secret|password/i.test(name))) throw new Fatal("that address has a secret in it, and it stays in the messages: its person should change that secret", 400);
  const near = await isNear(url);
  if (near) needsThisComputer(who, url.host);
  else if (url.protocol !== "https:") throw new Fatal("a server on the internet needs https", 400);
  return { url: url.href, near };
}

/** @returns {Server} what was asked for, once it is sure that it can be one */
export async function check({ name, url, seconds, key }, who) {
  personOf(who, true);
  if (!NAME.test(name)) throw new Fatal("the name of a server can only have lowercase letters, numbers, - and _, and up to 40", 400);
  if (!url) throw new Fatal(NO_PROGRAM, 400);
  if (seconds !== undefined && !(seconds >= 1 && seconds <= MAX_SECONDS)) throw new Fatal(`seconds goes from 1 to ${MAX_SECONDS}`, 400);
  if (key !== undefined && !KEY.test(key)) throw new Fatal("key has to be the name of the header where the key goes", 400);
  if (key && LOOKS_SECRET.test(key)) throw new Fatal("key is the name of a header or of a variable, and that looks like the key itself. If it is, it stays in the messages, so its person should change it", 400);
  return { person: who.holder, removed: who.removed, name, seconds: seconds && Number(seconds), key, ...await checkUrl(url, who) };
}
