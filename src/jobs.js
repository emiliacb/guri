/**
 * The work of the agents, as the right sidebar shows it: the subchannels with a goal. One with an agent has its `progress`, which the gateway
 * computes: here it is only put in its part, and the others with a goal have one of their own. The browser loads this file too.
 */
import { queueText } from "./machines.js";
import { when } from "./thread.js";
import { byId, line, titleOf } from "./view.js";

/** The parts by the state of what is in them, in their order. */
export const PARTS = { needs: "Needs attention", working: "Working now", stopped: "Stopped", goals: "Goals", todo: "To do", waiting: "Waiting", done: "Done", archived: "Archived" };
/** The ones that are below a row that folds them, because nothing has to be done with what they have. */
const FOLDED = ["todo", "waiting", "done", "archived"];

export const hasProgress = ({ progress }) => Boolean(progress);
export const hasGoal = ({ name, goal }) => Boolean(goal) && name.includes("/");

export const isOver = (progress) => ["done", "archived"].includes(progress?.state);
/** Whether the goal of a chat was met, also in one that was archived later. */
export const isMet = (progress) => isOver(progress) && progress.result !== undefined;
const endOf = (progress) => progress.state === "done" ? "Goal met" : [isMet(progress) ? "Goal met, archived" : "Archived", progress.step].filter(Boolean).join(" ");

/** The second line of a chat: what it asks, how it ended, or what is being done and where. A screen can say the `step` its own way. */
export function lineOf(progress, said = progress.until ? `${progress.step} ${when(progress.until)}` : progress.queued ? queueText(progress.queued) : progress.step || (progress.state === "todo" ? "Not started" : "")) {
  if (isOver(progress)) return endOf(progress);
  return progress.state === "needs" ? progress.needs?.text ?? "" : [said, progress.host].filter(Boolean).join(" · ");
}

/**
 * What goes over a conversation: its name in `parts`, each one with the channel that it opens, its `goal`, and where a chat was `asked`.
 * @returns {{ parts: { title: string, id?: number }[], goal: string, asked?: { id: number, title: string } }}
 */
export function headOf(places, channel, views = []) {
  const { name = "", goal = "", progress } = byId(places, channel) ?? {};
  const names = name ? name.split("/") : [];
  const parts = names.map((last, i) => {
    const path = names.slice(0, i + 1).join("/");
    const title = titleOf(views, path);
    return { title: title === path ? last : title, id: places.find((one) => one.name === path)?.id };
  });
  const from = progress && byId(places, progress.from);
  return { parts, goal: goal && [`${progress && isOver(progress) ? endOf(progress) : "Goal"}: ${line(goal)}`, progress?.host && `Runs in ${progress.host}`].filter(Boolean).join(" · "), asked: from && { id: from.id, title: `Asked in ${titleOf(views, from.name)}` } };
}

/**
 * The cards of the chats that one author opened in a row go together, with how many are done.
 * @param {any[]} items what threadOf() gives
 */
export function withChats(items) {
  const joined = [];
  for (const item of items) {
    const { type, message } = item;
    const last = joined.at(-1);
    if (type !== "message" || !message.content.child?.progress) joined.push(item);
    else if (last?.type === "chats" && last.message.author === message.author) last.chats.push(message);
    else joined.push({ type: "chats", message, chats: [message] });
  }
  const says = (chats) => {
    const done = chats.filter(({ content }) => isMet(content.child.progress)).length;
    return chats.length === 1 ? "opened a chat" : done === chats.length ? "All done" : `${done} of ${chats.length} done`;
  };
  return joined.map((item) => item.type === "chats" ? { ...item, text: says(item.chats) } : item);
}

/** How long something takes, as the clock of a chat that works, with two `digits` so it does not move. */
export function lasted(ms, digits = 2) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(digits, "0")}s`;
}

/**
 * The same chats, where each one goes after the ones that it waits for. The rest stays in its order.
 * @param {any[]} places the ones with `progress`
 */
export function inTurn(places) {
  const all = new Map(places.map((place) => [place.id, place]));
  const turns = new Map();
  /** How many of them are before one, in its longest chain. */
  function turnOf(id) {
    if (turns.has(id)) return turns.get(id);
    turns.set(id, 0); // chats can wait for each other in a circle, through the ones that they opened
    const turn = Math.max(0, ...all.get(id).progress.waits.filter((one) => all.has(one)).map((one) => turnOf(one) + 1));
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
  const all = goals.filter(hasProgress);
  const bots = agents.filter(({ name, model }) => model || all.some(({ progress }) => progress.agent === name)).map(({ name }) => name);
  const current = bots.includes(only) ? only : undefined;
  const needy = (name) => all.some(({ progress }) => progress.agent === name && progress.state === "needs");
  const rowsIn = (part) => inTurn(all.filter(({ progress }) => progress.state === part)
    .sort((a, b) => ["todo", "waiting"].includes(part) ? (a.progress.until ?? 0) - (b.progress.until ?? 0) || a.id - b.id : isOver({ state: part }) ? b.progress.since - a.progress.since : a.progress.since - b.progress.since))
    .filter(({ progress }) => !current || progress.agent === current)
    .map((place) => ({ ...place, agent: place.progress.agent, title: titleIn(place), text: lineOf(place.progress), part, news: part === "needs" }));
  const others = goals.filter((place) => !hasProgress(place))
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
