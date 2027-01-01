/**
 * The work of everybody, as the right sidebar shows it: the subchannels with a goal. One with somebody in charge has its `progress`, which the gateway
 * computes: here it is only put in its part, and the others with a goal have one of their own. The browser loads this file too.
 */
import { queueText } from "./machines.js";
import { when } from "./thread.js";
import { byId, line, wayTo } from "./view.js";
import { isAgent, shownName, shownPlace, withNames } from "./who.js";

/** The parts by the state of what is in them, in their order. */
export const PARTS = { needs: "Needs attention", working: "Working now", stopped: "Stopped", goals: "Goals", todo: "To do", waiting: "Waiting", done: "Done", archived: "Archived" };
/** The ones that are below a row that folds them, because nothing has to be done with what they have. */
const FOLDED = ["todo", "waiting", "done", "archived"];

export const hasProgress = ({ progress }) => Boolean(progress);
export const hasGoal = ({ name, goal }) => Boolean(goal) && name.includes("/");

export const isOver = (progress) => ["done", "archived"].includes(progress?.state);
/** Whether the goal of a chat was met, also in one that was archived later. */
const isMet = (progress) => isOver(progress) && progress.result !== undefined;
const endOf = (progress) => progress.state === "done" ? "Goal met" : [isMet(progress) ? "Goal met, archived" : "Archived", progress.step].filter(Boolean).join(" ");

/** Whether a chat waits for who looks: it asks them something, or they are in charge of it and it is to do. */
export const isFor = ({ state, on }, me) => on === undefined ? state === "needs" : on === me;

/** The part that a chat is in for who looks. What another person has to answer only waits. */
export const partOf = (progress, me) => isFor(progress, me) ? "needs" : progress.state === "needs" ? "waiting" : progress.state;

/** The second line of a chat: what it asks, how it ended, or what is being done and where. A screen can say the `step` its own way. */
export function lineOf(progress, now, said = progress.until ? `${progress.step} ${when(progress.until)}` : progress.queued ? queueText(progress.queued, now) : progress.step || (progress.state === "todo" ? "Not started" : "")) {
  if (isOver(progress)) return endOf(progress);
  return progress.state === "needs" ? progress.step || (progress.needs?.text ?? "") : [said, progress.host].filter(Boolean).join(" · ");
}

/** The chats that somebody is in charge of and that are not over, of the ones that who looks can see: first what is for them, and the last one that changed. */
export function doingOf(places, name, me) {
  const turn = ({ progress }) => Object.keys(PARTS).indexOf(partOf(progress, me));
  return places.filter(({ progress }) => progress?.agent === name && !isOver(progress)).sort((a, b) => turn(a) - turn(b) || b.progress.since - a.progress.since);
}

/**
 * What goes over a conversation: its name in `parts`, each one with the channel that it opens, its `goal`, and where a chat was `asked`.
 * @returns {{ parts: { title: string, id?: number }[], goal: string, asked?: { id: number, title: string } }}
 */
export function headOf(app, channel) {
  const places = app.places();
  const { name = "", goal = "", progress } = byId(places, channel) ?? {};
  const names = name ? name.split("/") : [];
  const parts = names.map((last, i) => {
    const path = names.slice(0, i + 1).join("/");
    const title = shownPlace(app, path);
    const { view, channel: id } = wayTo(app, path);
    return { title: i && (title === path || path.startsWith("@")) ? last : title, ...(view ? { view } : { id }) };
  });
  const from = progress && byId(places, progress.from);
  return { parts, goal: goal && [`${progress && isOver(progress) ? endOf(progress) : "Goal"}: ${withNames(app, line(goal))}`, progress?.host && `Runs in ${progress.host}`].filter(Boolean).join(" · "), asked: from && { id: from.id, title: `Asked in ${shownPlace(app, from.name)}` } };
}

/** What a chat says where nothing is written yet. */
export const emptyText = (app, { agent }) => isAgent(app, agent) ? `Here you see how ${shownName(app, agent)} works on this goal.\nWhat you write below, it reads.` : `${shownName(app, agent)} is in charge of this goal.`;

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
 * The tabs of the agents and of the people with work, and the rows of the subchannels with a goal of the one that is chosen, or of all. What needs the person, works or was stopped is in the order in
 * which it started, with the `heading` over the first one of each part, what will go on alone has the next one to start first, and the ones that are over have the last one first.
 * @param {any[]} places what app.places() gives
 * @param {any[]} agents what app.agents() gives
 * @param {{ me?: string, only?: string, now?: number, isFolded?: (part: string) => boolean }} [shown] `me` is who looks, `only` the name of a tab, and `now` the time in the gateway
 */
export function workOf(places, agents, { me, only, now, isFolded = () => true } = {}) {
  const app = { agents: () => agents };
  const goals = places.filter(hasGoal);
  const all = goals.filter(hasProgress);
  const names = agents.filter(({ name, model }) => model || all.some(({ progress }) => progress.agent === name)).map(({ name }) => name);
  const current = names.includes(only) ? only : undefined;
  const isBot = (name) => agents.some((one) => one.name === name && one.model); // only its turn has a clock, and can be stopped
  const needy = (name) => all.some(({ progress }) => progress.agent === name && isFor(progress, me));
  const rowsIn = (part) => inTurn(all.filter(({ progress }) => partOf(progress, me) === part)
    .sort((a, b) => ["todo", "waiting"].includes(part) ? (a.progress.until ?? 0) - (b.progress.until ?? 0) || a.id - b.id : isOver({ state: part }) ? b.progress.since - a.progress.since : a.progress.since - b.progress.since))
    .filter(({ progress }) => !current || progress.agent === current)
    .map((place) => ({ ...place, agent: place.progress.agent, title: titleIn(place), text: withNames(app, lineOf(place.progress, now)), part, live: part === "working" && isBot(place.progress.agent), news: part === "needs" }));
  const others = goals.filter((place) => !hasProgress(place))
    .map((place) => ({ ...place, agent: place.name.startsWith("@") ? place.name.slice(1).split("/")[0] : undefined, title: titleIn(place), text: withNames(app, line(place.goal)), part: "goals" }))
    .filter(({ agent }) => !current || agent === current || !names.includes(agent)); // one of nobody has no tab of its own
  const below = (part) => {
    const inside = rowsIn(part);
    const folded = isFolded(part);
    return inside.length ? [{ id: `/${part}`, title: PARTS[part], name: "", part, header: true, folded, count: inside.length }, ...(folded ? [] : inside)] : [];
  };
  const titled = (rows) => rows.map((row, i) => i ? row : { ...row, heading: PARTS[row.part] });

  return {
    tabs: [{ title: "All", current: !current }, ...names.map((name) => ({ title: shownName(app, name), path: name, current: name === current, notifies: needy(name) }))],
    rows: [...["needs", "working", "stopped"].flatMap((part) => titled(rowsIn(part))), ...titled(others), ...FOLDED.flatMap(below)],
  };
}
