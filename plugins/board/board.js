import { Fatal } from "guri";
import { inTurn } from "guri/ui";
import { OFF, chosen, tellAll } from "./summaries.js";

/** The chats of the person who looks, as cards in columns. The core has all that there is to know of them, in the `progress` of each channel. */
const COLUMNS = { "to do": "To do", "in progress": "In progress", blocked: "Blocked", done: "Done" };

function cardOf({ id, path, goal, progress: { agent, state, column, step, since, until, needs, result, host } }, { note, ...shown }) {
  return {
    id, agent, since, title: path.split("/").slice(2).join("/"), text: goal, note: note ?? needs?.text ?? ([step, step && host].filter(Boolean).join(" · ") || result), at: until, live: state === "working", ...shown,
    actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: id } }],
  };
}

export async function board(_, who) {
  const chats = (await who.call("GET /channels")).filter(({ progress }) => progress).sort((a, b) => b.progress.since - a.progress.since || b.id - a.id);
  const told = await tellAll(chats, who);
  return { kind: "board", title: "Board", columns: Object.entries(COLUMNS).map(([column, title]) => ({ title, drop: { path: "PATCH /channels/:channel", input: { status: column }, as: "channel" }, cards: inTurn(chats.filter(({ progress }) => progress.column === column)).map((chat) => cardOf(chat, told.get(chat.id))) })) };
}

export async function settings(_, { call, settings }) {
  const models = await call("model/offered");
  return {
    options: [{
      name: "summaries", type: "choice", title: "Summaries of the chats", value: chosen(settings, models), choices: [{ value: OFF, title: "Off" }, ...models.map(({ name }) => ({ value: name, title: name }))],
      help: "The model that reads the last messages of each chat and writes what its agent is doing. It spends your key, a little for each chat that has something new while somebody looks at the board. Without a summary, a card says how its chat is",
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
