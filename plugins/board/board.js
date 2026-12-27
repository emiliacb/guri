import { inTurn } from "guri/ui";

/** The tasks of the person who looks, as cards in columns. The core has all that there is to know of them, in the `task` of each channel. */
const COLUMNS = { waiting: "Waiting", working: "Working now", needs: "Needs attention", done: "Archived" }; // in the order in which a task goes on

function cardOf({ id, path, goal, task: { agent, state, step, since, needs, result, host } }) {
  return {
    id, agent, since, title: path.split("/").slice(2).join("/"), text: goal, note: needs?.text ?? ([step, step && host].filter(Boolean).join(" · ") || result),
    mark: state === "needs", live: state === "working",
    actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: id } }],
  };
}

export async function board(_, { call }) {
  const tasks = (await call("GET /channels")).filter(({ task }) => task).sort((a, b) => b.task.since - a.task.since);
  const waiting = inTurn(tasks);
  const inColumn = (state) => state === "waiting" ? waiting : tasks.filter(({ task }) => task.state === state);
  return { kind: "board", title: "Board", columns: Object.entries(COLUMNS).map(([state, title]) => ({ title, cards: inColumn(state).map(cardOf) })) };
}
