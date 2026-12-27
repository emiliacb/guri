/**
 * The work of the agents, as the right sidebar shows it: the subchannels with a goal. A task is a channel with `task`, which the gateway
 * computes: here it is only put in its part, and the others with a goal have one of their own. The browser loads this file too.
 */
import { when } from "./thread.js";
import { byId, line, titleOf } from "./view.js";

/** The parts by the state of what is in them, in their order. */
export const PARTS = { needs: "Needs attention", working: "Working now", stopped: "Stopped", goals: "Goals", todo: "To do", waiting: "Waiting", done: "Done", archived: "Archived" };
/** The ones that are below a row that folds them, because nothing has to be done with what they have. */
const FOLDED = ["todo", "waiting", "done", "archived"];

export const hasTask = ({ task }) => Boolean(task);
export const hasGoal = ({ name, goal }) => Boolean(goal) && name.includes("/");

export const isOver = (task) => ["done", "archived"].includes(task?.state);
/** Whether the goal of a task was met, also in one that was archived later. */
export const isMet = (task) => isOver(task) && task.result !== undefined;
const endOf = (task) => task.state === "done" ? "Goal met" : [isMet(task) ? "Goal met, archived" : "Archived", task.step].filter(Boolean).join(" ");

/** The second line of a task: what it asks, how it ended, or what is being done and where. A screen can say the `step` its own way. */
export function lineOf(task, said = task.until ? `${task.step} ${when(task.until)}` : task.step || (task.state === "todo" ? "Not started" : "")) {
  if (isOver(task)) return endOf(task);
  return task.state === "needs" ? task.needs?.text ?? "" : [said, task.host].filter(Boolean).join(" · ");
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
  return { parts, goal: goal && [`${task && isOver(task) ? endOf(task) : "Goal"}: ${line(goal)}`, task?.host && `Runs in ${task.host}`].filter(Boolean).join(" · "), asked: from && { id: from.id, title: `Asked in ${titleOf(views, from.name)}` } };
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
    const done = tasks.filter(({ content }) => isMet(content.child.task)).length;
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
 * The same tasks, where each one goes after the ones that it waits for. The rest stays in its order.
 * @param {any[]} places the ones with a task
 */
export function inTurn(places) {
  const all = new Map(places.map((place) => [place.id, place]));
  const turns = new Map();
  /** How many of them are before one, in its longest chain. */
  function turnOf(id) {
    if (turns.has(id)) return turns.get(id);
    turns.set(id, 0); // tasks can wait for each other in a circle, through the ones that they opened
    const turn = Math.max(0, ...all.get(id).task.waits.filter((one) => all.has(one)).map((one) => turnOf(one) + 1));
    turns.set(id, turn);
    return turn;
  }
  return places.toSorted((a, b) => turnOf(a.id) - turnOf(b.id));
}

const titleIn = ({ name }) => name.split("/").at(-1);

/**
 * The tabs by agent, and the rows of the subchannels with a goal of the one that is chosen, or of all. What needs the person, works or was stopped is in the order in
 * which it started, what will go on alone has the next one to start first, and the ones that are over have the last one first.
 * @param {any[]} places what app.places() gives
 * @param {any[]} agents what app.agents() gives
 * @param {{ only?: string, isFolded?: (part: string) => boolean }} [shown] `only` is the name of an agent
 */
export function workOf(places, agents, { only, isFolded = () => true } = {}) {
  const goals = places.filter(hasGoal);
  const all = goals.filter(hasTask);
  const bots = agents.filter(({ name, model }) => model || all.some(({ task }) => task.agent === name)).map(({ name }) => name);
  const current = bots.includes(only) ? only : undefined;
  const needy = (name) => all.some(({ task }) => task.agent === name && task.state === "needs");
  const rowsIn = (part) => inTurn(all.filter(({ task }) => task.state === part)
    .sort((a, b) => ["todo", "waiting"].includes(part) ? (a.task.until ?? 0) - (b.task.until ?? 0) || a.id - b.id : isOver({ state: part }) ? b.task.since - a.task.since : a.task.since - b.task.since))
    .filter(({ task }) => !current || task.agent === current)
    .map((place) => ({ ...place, agent: place.task.agent, title: titleIn(place), text: lineOf(place.task), part, news: part === "needs" }));
  const others = goals.filter((place) => !hasTask(place))
    .map((place) => ({ ...place, agent: place.name.startsWith("@") ? place.name.slice(1).split("/")[0] : undefined, title: titleIn(place), text: line(place.goal), part: "goals" }))
    .filter(({ agent }) => !current || agent === current);
  /** Some of its letters, if the first one is not enough to tell it from the others. */
  const markOf = (name) => bots.some((other) => other !== name && other[0] === name[0]) ? name[0].toUpperCase() + name.slice(1, 2) : undefined;
  const below = (part) => {
    const inside = rowsIn(part);
    const folded = isFolded(part);
    return inside.length ? [{ id: `/${part}`, title: PARTS[part], name: "", part, header: true, folded, count: inside.length }, ...(folded ? [] : inside)] : [];
  };

  return {
    tabs: [{ title: "All", current: !current }, ...bots.map((name) => ({ title: name, path: name, mark: markOf(name), current: name === current, news: needy(name) }))],
    rows: [...["needs", "working", "stopped"].flatMap(rowsIn), ...others, ...FOLDED.flatMap(below)],
  };
}
