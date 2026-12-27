import { inTurn } from "guri/ui";

/** The tasks of the person who looks, as cards in columns. The core has all that there is to know of them, in the `task` of each channel. */
const COLUMNS = { "to do": "To do", "in progress": "In progress", blocked: "Blocked", done: "Done" };

function cardOf({ id, path, goal, task: { agent, state, column, step, since, until, needs, result, host } }) {
  return {
    id, agent, since, title: path.split("/").slice(2).join("/"), text: goal, note: needs?.text ?? (column === "to do" ? "" : [step, step && host].filter(Boolean).join(" · ") || result), at: column === "to do" ? undefined : until, live: state === "working",
    actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: id } }],
  };
}

export async function board(_, { call }) {
  const tasks = (await call("GET /channels")).filter(({ task }) => task).sort((a, b) => b.task.since - a.task.since || b.id - a.id);
  return { kind: "board", title: "Board", columns: Object.entries(COLUMNS).map(([column, title]) => ({ title, drop: { path: "PATCH /channels/:channel", input: { status: column }, as: "channel" }, cards: inTurn(tasks.filter(({ task }) => task.column === column)).map(cardOf) })) };
}
