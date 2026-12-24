/** The tasks of the person who looks, as cards in columns. The core has all that there is to know of them, in the `task` of each channel. */
const COLUMNS = { needs: "Needs attention", working: "Working now", waiting: "Waiting", done: "Archived" };

function cardOf({ id, path, goal, task: { agent, state, step, since, needs, result } }) {
  return {
    id, agent, since, title: path.split("/").slice(2).join("/"), text: goal, note: needs?.text ?? (step || result),
    mark: state === "needs", live: state === "working",
    actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: id } }],
  };
}

export async function board(_, { call }) {
  const tasks = (await call("GET /channels")).filter(({ task }) => task).sort((a, b) => b.task.since - a.task.since);
  return { kind: "board", title: "Board", columns: Object.entries(COLUMNS).map(([state, title]) => ({ title, cards: tasks.filter(({ task }) => task.state === state).map(cardOf) })) };
}
