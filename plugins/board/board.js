import { Fatal } from "guri";
import { inTurn } from "guri/ui";
import { OFF, chosen, offered, tellAll } from "./summaries.js";

/** The tasks of the person who looks, as cards in columns. The core has all that there is to know of them, in the `task` of each channel. */
const COLUMNS = { "to do": "To do", "in progress": "In progress", blocked: "Blocked", done: "Done" };

function cardOf({ id, path, goal, task: { agent, state, column, step, since, until, needs, result, host } }, { note, ...shown }) {
  return {
    id, agent, since, title: path.split("/").slice(2).join("/"), text: goal, note: note ?? needs?.text ?? (column === "to do" ? "" : [step, step && host].filter(Boolean).join(" · ") || result), at: column === "to do" ? undefined : until, live: state === "working", ...shown,
    actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: id } }],
  };
}

export async function board(_, { call, guri, person }) {
  const tasks = (await call("GET /channels")).filter(({ task }) => task).sort((a, b) => b.task.since - a.task.since || b.id - a.id);
  const told = tellAll(guri, person, tasks);
  return { kind: "board", title: "Board", columns: Object.entries(COLUMNS).map(([column, title]) => ({ title, drop: { path: "PATCH /channels/:channel", input: { status: column }, as: "channel" }, cards: inTurn(tasks.filter(({ task }) => task.column === column)).map((task) => cardOf(task, told.get(task.id))) })) };
}

export const settings = (_, { guri }) => ({
  options: [{
    name: "summaries", type: "choice", title: "Summaries of the tasks", value: chosen(guri), choices: [{ value: OFF, title: "Off" }, ...offered(guri).map((name) => ({ value: name, title: name }))],
    help: "The model that reads the last messages of each task and writes what it is doing. It spends your key, a little for each task that has something new while somebody looks at the board. Without a summary, a card says how its task is",
    change: { path: "PATCH /board/settings", field: "summaries" },
  }],
});

export async function saveSettings({ summaries }, { call, guri }) {
  if (![OFF, ...offered(guri)].includes(summaries)) throw new Fatal(`the summaries can be ${[OFF, ...offered(guri)].join(", ")}`, 400);
  await call("config/save", { name: "board", values: { summaries } });
  await call("view/refresh", { path: "GET /board" });
  return {};
}
