/**
 * The work of the agents, as the right sidebar shows it: the subchannels with a goal. A task is a channel with `task`, which the gateway
 * computes: here it is only put in its part, and the others with a goal have one of their own. The browser loads this file too.
 */
import { byId, line, titleOf } from "./view.js";

/** The parts by the state of what is in them, in their order. */
export const PARTS = { needs: "Needs attention", working: "Working now", waiting: "Waiting", goals: "Goals", done: "Archived" };
const ARCHIVED = "/archived"; // the row that folds them

export const hasTask = ({ task }) => Boolean(task);
export const hasGoal = ({ name, goal }) => Boolean(goal) && name.includes("/");

/** The second line of a task: what it asks, or what is being done and where. A screen can say the `step` its own way. */
export function lineOf({ state, step, needs, result, host }, said = step) {
  if (state === "needs") return needs?.text ?? "";
  return state === "done" ? result ? "Goal met" : "Archived" : [said, host].filter(Boolean).join(" · ");
}

/**
 * What goes over a conversation: its name in `parts`, each one with the channel that it opens, its `goal`, and where a task was `asked`.
 * @returns {{ parts: { title: string, id?: number }[], goal: string, asked?: { id: number, title: string } }}
 */
export function headOf(places, channel, views = []) {
  const { name = "", goal = "", task } = byId(places, channel) ?? {};
  const names = name ? name.split("/") : [];
  const parts = names.map((last, i) => {
    const path = names.slice(0, i + 1).join("/");
    const title = titleOf(views, path);
    return { title: title === path ? last : title, id: places.find((one) => one.name === path)?.id };
  });
  const from = task && byId(places, task.from);
  const says = task?.state !== "done" ? "Goal" : task.result ? "Goal met, archived" : "Archived";
  return { parts, goal: goal && [`${says}: ${line(goal)}`, task?.host && `Runs in ${task.host}`].filter(Boolean).join(" · "), asked: from && { id: from.id, title: `Asked in ${titleOf(views, from.name)}` } };
}

/**
 * The cards of the tasks that one author opened in a row go together, with how many are done.
 * @param {any[]} items what threadOf() gives
 */
export function withTasks(items) {
  const joined = [];
  for (const item of items) {
    const { type, message } = item;
    const last = joined.at(-1);
    if (type !== "message" || !message.content.child?.task) joined.push(item);
    else if (last?.type === "tasks" && last.message.author === message.author) last.tasks.push(message);
    else joined.push({ type: "tasks", message, tasks: [message] });
  }
  const says = (tasks) => {
    const done = tasks.filter(({ content }) => content.child.task.state === "done").length;
    return tasks.length === 1 ? tasks[0].content.text : done === tasks.length ? "All done" : `${done} of ${tasks.length} done`;
  };
  return joined.map((item) => item.type === "tasks" ? { ...item, text: says(item.tasks) } : item);
}

/** How long something takes, as the clock of a task that works, with two `digits` so it does not move. */
export function lasted(ms, digits = 2) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(digits, "0")}s`;
}

/**
 * The tasks that wait, with the next one to start first: each one goes after the ones that it waits for, and else the oldest goes first.
 * @param {any[]} places the ones with a task
 */
export function inTurn(places) {
  const waiting = new Map(places.filter(({ task }) => task.state === "waiting").map((place) => [place.id, place]));
  const turns = new Map();
  /** How many waiting tasks are before one, in its longest chain. */
  function turnOf(id) {
    if (turns.has(id)) return turns.get(id);
    turns.set(id, 0); // tasks can wait for each other in a circle, through the ones that they opened
    const turn = Math.max(0, ...waiting.get(id).task.waits.filter((one) => waiting.has(one)).map((one) => turnOf(one) + 1));
    turns.set(id, turn);
    return turn;
  }
  return [...waiting.values()].sort((a, b) => turnOf(a.id) - turnOf(b.id) || a.id - b.id);
}

const titleIn = ({ name }) => name.split("/").at(-1);

/**
 * The tabs by agent, and the rows of the subchannels with a goal of the one that is chosen, or of all. What needs the person and what works is in the order in
 * which it started, what waits has the next one to start first, and the archived ones have the last one first, below a row that is folded until it is opened.
 * @param {any[]} places what app.places() gives
 * @param {any[]} agents what app.agents() gives
 * @param {{ only?: string, folded?: boolean }} [shown] `only` is the name of an agent
 */
export function workOf(places, agents, { only, folded = true } = {}) {
  const goals = places.filter(hasGoal);
  const all = goals.filter(hasTask);
  const bots = agents.filter(({ name, model }) => model || all.some(({ task }) => task.agent === name)).map(({ name }) => name);
  const current = bots.includes(only) ? only : undefined;
  const needy = (name) => all.some(({ task }) => task.agent === name && task.state === "needs");
  const waiting = inTurn(all);
  const rowsIn = (part) => (part === "waiting" ? waiting : all.filter(({ task }) => task.state === part)
    .sort((a, b) => part === "done" ? b.task.since - a.task.since : a.task.since - b.task.since))
    .filter(({ task }) => !current || task.agent === current)
    .map((place) => ({ ...place, agent: place.task.agent, title: titleIn(place), text: lineOf(place.task), part, news: part === "needs" }));
  const others = goals.filter((place) => !hasTask(place))
    .map((place) => ({ ...place, agent: place.name.startsWith("@") ? place.name.slice(1).split("/")[0] : undefined, title: titleIn(place), text: line(place.goal), part: "goals" }))
    .filter(({ agent }) => !current || agent === current);
  const archived = rowsIn("done");

  return {
    tabs: [{ title: "All", current: !current }, ...bots.map((name) => ({ title: name, path: name, current: name === current, news: needy(name) }))],
    rows: [...["needs", "working", "waiting"].flatMap(rowsIn), ...others, ...(archived.length ? [{ id: ARCHIVED, title: PARTS.done, name: "", part: "done", header: true, folded, count: archived.length }, ...(folded ? [] : archived)] : [])],
  };
}
