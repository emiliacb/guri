import { join } from "node:path";
import { Fatal, readJson, writeWhole } from "guri";
import { FIRST, checkedOf, inTurn, isFor, seenOf } from "guri/ui";
import { OFF, chosen, tellAll } from "./summaries.js";

/** The chats of the person who looks, of agents and of people, as cards in columns. The core has all that there is to know of them, in the `progress` of each channel. */
const COLUMNS = { "to do": "To do", "in progress": "In progress", blocked: "Blocked", done: "Done" };

function cardOf({ id, path, goal, last, progress }, { note, ...shown }, { person, bots }) {
  const { agent, state, step, since, until, needs, result, host } = progress;
  return {
    id, agent, since, needs: isFor(progress, person), title: path.split("/").slice(2).join("/"), text: goal, note: note ?? ([step, step && host].filter(Boolean).join(" · ") || needs?.text || result), at: until, live: state === "working" && bots.has(agent), ...shown, last,
    actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: id } }],
  };
}

/** Which chats a person sees and in what order, in board.json by the name of each one, after a `change` of it if there is one. */
function chosenBy({ dir, person }, change) {
  const path = join(dir, "board.json");
  const all = readJson(path);
  const mine = { ...FIRST, ...all[person], ...change };
  if (change) writeWhole(path, JSON.stringify({ ...all, [person]: mine }));
  return mine;
}

/** board/reset: the person who stays keeps how they look at their board, without the chats that are gone. */
export function reset({ owner }, { dir }) {
  const path = join(dir, "board.json");
  const { hand, agents, ...kept } = readJson(path)[owner] ?? {};
  writeWhole(path, JSON.stringify({ [owner]: kept }));
}

export async function saveFilters(change, who) {
  let checked;
  try { checked = checkedOf(change); } catch ({ message }) { throw new Fatal(message, 400); }
  chosenBy(who, checked);
  for (const path of ["GET /board", "GET /board/short"]) await who.call("view/refresh", { path });
  return {};
}

/** When something last happened in a chat, with the `last` of its messages. */
const lastOf = ({ progress }, last = 0) => Math.max(progress.since, last);

export async function board(_, who) {
  const found = (await who.call("GET /channels")).filter(({ progress }) => progress);
  const told = await tellAll(found, who);
  const how = { person: who.person, bots: new Set((await who.call("GET /agents")).filter(({ model }) => model).map(({ name }) => name)) }; // only their turns have a clock
  const chats = found.map((chat) => ({ ...chat, last: lastOf(chat, told.get(chat.id).last) })).sort((a, b) => b.last - a.last || b.id - a.id);
  return { kind: "board", title: "Board", filters: { chosen: chosenBy(who), path: "PUT /board/filters" }, columns: Object.entries(COLUMNS).map(([column, title]) => ({ title, drop: { path: "PATCH /channels/:channel", input: { status: column }, as: "channel" }, cards: inTurn(chats.filter(({ progress }) => progress.column === column)).map((chat) => cardOf(chat, told.get(chat.id), how)) })) };
}

/** GET /board/short, with the chats that the filters of the person leave. It asks no model for summaries: a sidebar can show it all day. */
export async function short(_, who) {
  const mine = chosenBy(who);
  const found = (await who.call("GET /channels")).filter(({ progress }) => progress);
  const read = mine.active === FIRST.active ? [] : await who.call("chat/read", { channels: found.map(({ id }) => id) });
  const last = new Map(read.map(({ channel, messages }) => [channel, messages.at(-1)?.at]));
  const chats = seenOf(found.map((chat) => ({ ...chat, agent: chat.progress.agent, needs: isFor(chat.progress, who.person), last: lastOf(chat, last.get(chat.id)) })), mine);
  return { rows: Object.entries(COLUMNS).map(([column, title]) => ({ id: column, title, count: chats.filter(({ progress }) => progress.column === column).length })) };
}

export async function settings(_, { call, settings }) {
  const models = await call("model/offered");
  return {
    options: [{
      name: "summaries", type: "choice", title: "Summaries of the chats", value: chosen(settings, models), choices: [{ value: OFF, title: "Off" }, ...models.map(({ name }) => ({ value: name, title: name }))],
      help: "The model that reads the last messages of each chat and writes what its agent is doing. It never gets a chat between people. It spends your key, a little for each chat that has something new while somebody looks at the board. Without a summary, a card says how its chat is",
      change: { path: "PATCH /board/settings", field: "summaries" },
    }],
  };
}

export async function saveSettings({ summaries }, { call }) {
  const names = [OFF, ...(await call("model/offered")).map(({ name }) => name)];
  if (!names.includes(summaries)) throw new Fatal(`the summaries can be ${names.join(", ")}`, 400);
  await call("config/save", { values: { summaries } });
  await call("view/refresh", { path: "GET /board" });
  return {};
}
