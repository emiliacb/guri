/** The conversation: its messages, and what the agent that answers does now. */
import { machineLines, machineText, threadOf, when, withTasks, writtenBy } from "guri/ui";
import { around, avatar, button, col, dot, icon, isAgent, part, row, text } from "./elements.js";
import { markdownNodes } from "./markdown.js";
import { tasksNode } from "./tasks.js";

const TOGETHER_MS = 5 * 60_000; // two messages of the same author closer than this are one block
export const WIDE = 760;
export const PAGE = 150; // how many messages are drawn, until the person asks for the ones before

const clock = (at) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const dayOf = (at) => new Date(at).toDateString();

function dayName(at) {
  const day = new Date(at);
  const today = new Date();
  const days = Math.round((new Date(today).setHours(0, 0, 0, 0) - new Date(day).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days < 2) return days ? "Yesterday" : "Today";
  return day.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", ...(day.getFullYear() !== today.getFullYear() && { year: "numeric" }) });
}

const line = (words, key) => row({ key, wide: true, gap: 12, pt: 20 }, col({ grow: 1, h: 1, fill: "line" }), text(words, { size: 12, weight: 500, color: "quiet" }), col({ grow: 1, h: 1, fill: "line" }));

/** The place of who writes, and what goes at its right. */
const block = (key, side, ...body) => row({ key, middle: false, gap: 12, wide: true, group: true, role: "article" }, col({ w: 34, middle: true }, side), col({ grow: 1, basis: 0, shrink: true }, body));

/** A channel that somebody opened from here. */
function cardNode(app, { id, name, status, count, last }, { who, opened, author, text: words }, picked) {
  const work = app.work(id);
  const said = count - opened; // what opened the ones inside is not a message of anybody
  const below = work ? `${work.bot} is working` : author ? `${author}: ${words}` : !said && "Nobody wrote yet";
  return col({ h: 46.25, wide: true }, row({ key: `card ${id}`, pin: [-5, null, null, 0], h: 56.25, maxw: 540, gap: 10, pr: 10, radius: 10, ring: picked, hover: "hover", role: "button", label: name, do: ["go", id] },
    col({ tall: true, pt: 7, pl: 4 }, icon("elbow", { color: "strong" })),
    col({ gap: 1, shrink: true }, row({ gap: 8 }, text(name.split("/").at(-1), { weight: 650, cut: true, shrink: true }), who.length > 0 && col({ w: 4 + 14 * who.length, h: 18 }, who.map((one, i) => row({ pin: [-2, null, null, 14 * i - 2], pad: 2, radius: isAgent(app, one) ? 8 : 11, fill: "back" }, avatar(app, one, 18)))),
      said > 0 && text(`${said} message${said === 1 ? "" : "s"} · ${when(last)}`, { size: 12, tabular: true, color: "quiet", cut: true, shrink: true }), status && row({ px: 6, radius: 5, fill: "hover" }, text(status, { size: 12, color: "quiet" }))),
      below && row({ gap: 7 }, work && dot("good", { pulse: true }), text(below, { size: 13.5, color: "quiet", cut: true, shrink: true }))),
    row({ pl: 8 }, icon("chevron-right", { size: 15 }))));
}

function messageNode(app, message, again, { picked, chosen, peek, tasks }) {
  const { id, person, author, at, content: { system, child, text: said } } = message;
  const key = `message ${id}`;
  const alone = system && !person;
  const ring = key === chosen && around(7, 11);
  const words = tasks ? [tasks] : child ? [cardNode(app, child, peek(child), id === picked)] :
    col({ wide: true, gap: 8 }, markdownNodes(app, said?.trim() ? said : "(no reply)", key).map((node) => alone && node.t === "text" ? { ...node, size: 14, line: 21, color: "quiet" } : node));
  if (again) return col({ pt: 10, wide: true, key: `${key} again` }, block(key, undefined, ring, words));
  return col({ pt: 14, wide: true, key: `${key} first` }, block(key, alone ? undefined : avatar(app, author, 34), ring,
    row({ gap: 8, baseline: true, middle: false }, text(alone ? "guri" : author, alone ? { size: 14, line: 18.9, weight: 500, color: "quiet" } : { size: 15, line: 20.25, weight: 600 }), text(clock(at), { size: 12, line: 16.2, tabular: true, color: "quiet", help: new Date(at).toLocaleString("en-GB") }), writtenBy(message) && text(writtenBy(message), { size: 12, line: 16.2, color: "quiet" })), words));
}

/** What the agent does now, which changes each second, apart from the conversation. */
export function workTree(work, ms) {
  if (!work) return undefined;
  const seconds = Math.floor(ms / 1000);
  const lasted = seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  const doing = work.machine ? machineText(work.machine) : work.tool ? `Using ${work.tool}` : work.type === "command" ? "Working" : "Thinking";
  return row({ gap: 8, h: 28, role: "status" }, dot("good", { pulse: true, w: 8, h: 8 }), text(doing), !work.machine && text(`· ${lasted}`, { tabular: true, color: "quiet" }),
    button("Stop", ["stop"], "", { small: true, ink: "quiet", icon: "stop", help: "Stop what it is doing", helpkeys: ["Esc"], key: "stop the work" }));
}

function quietOf(app) {
  const { channel } = app.state;
  if (app.work(channel)) return [];
  const { task } = app.places().find(({ id }) => id === channel) ?? {};
  return [...(task?.state === "waiting" ? [{ text: `${task.agent} is waiting · ${task.step}` }] : []), ...machineLines(app.machines(channel))];
}

/** What a task waits for and what the computers of the agents do while nobody works, apart as well: some lines count the seconds. */
export const machinesTree = (app) => col({ gap: 4, wide: true, pt: 14, pl: 46, role: "status" }, quietOf(app).map(({ text: said }) => text(said, { size: 13, color: "quiet", wrap: true })));

/** What to do where there is nothing to read. */
function emptyNode(app) {
  const { state } = app;
  const name = app.placeName(state.channel);
  const who = name.startsWith("@") && name.slice(1).split("/")[0];
  const { task } = app.places().find(({ id }) => id === state.channel) ?? {};
  const page = (lead, title, about, ...choices) => col({ grow: 1, wide: true, middle: true, center: true, gap: 6, py: 20 }, lead, text(title, { size: 17, weight: 600, track: -0.01 }), text(about, { color: "quiet", wrap: true, mid: true, maxw: 370 }), !task && row({ gap: 8, pt: 14, flow: true, center: true }, choices));
  const say = (words) => button(words, ["say", words]);
  if (state.channel === null) {
    const agents = app.places().filter((place) => /^@[^/]+$/.test(place.name) && isAgent(app, place.name.slice(1))).slice(0, 3);
    return page(undefined, "No channel is open", "Channels are where people and agents work\non the same thing. A direct message is private.",
      button("Go to or create a channel", ["seek", "", "button Go to or create a channel"], "primary", { icon: "search" }), agents.map(({ id, name: agent }) => button(agent.slice(1), ["go", id], "", { lead: avatar(app, agent) })));
  }
  if (task) return page(avatar(app, task.agent, 34), name.split("/").at(-1), `Here you see how ${task.agent} does this task. What you write below, it reads.`);
  if (who) return page(avatar(app, who, 34), name.slice(1), isAgent(app, who) ? "This conversation is private.\nWrite below and it answers here." : "Only the two of you read this conversation.", ...(isAgent(app, who) && !name.includes("/") ? [say("What can you do?"), say("What did you do today?")] : []));
  return page(undefined, `This is the start of ${name}`, "Everybody in the channel reads what is\nwritten here. Name an agent and it answers.", button("Name an agent", ["mention"], "", { icon: "at-sign" }));
}

/**
 * @param {any} app
 * @param {any[]} messages the ones to draw
 * @param {{ picked?: number, chosen?: string, size: number, open: (key: string) => boolean, peek: (child: any) => any }} how the subchannel and the message that the arrows chose, how many are drawn, whether a group of tasks is open, and what createPeeks() gives
 */
export function threadTree(app, messages, { picked, chosen, size, open, peek }) {
  const work = app.work(app.state.channel);
  const items = withTasks(threadOf(messages, Boolean(work)));
  const shown = items.slice(-size);
  const nodes = [];
  let previous;
  for (const { type, message, tasks } of shown) {
    if (message) {
      const { id, author, at, content } = message;
      const sameDay = previous && dayOf(previous.at) === dayOf(at);
      if (!sameDay && (previous || dayOf(at) !== dayOf(Date.now()))) nodes.push(line(dayName(at), `day ${id}`));
      const again = sameDay && previous.author === author && ![previous, message].some((one) => one.content.system || writtenBy(one)) && at - previous.at < TOGETHER_MS && Boolean(content);
      const cards = tasks && tasksNode(app, tasks.map((one) => one.content.child), { key: `tasks ${id}`, open: open(`tasks ${id}`), picked: tasks.find((one) => one.id === picked)?.content.child.id });
      nodes.push(messageNode(app, message, again, { picked, chosen, peek, tasks: cards }));
      previous = tasks?.at(-1) ?? message;
    } else if (type === "cleared") nodes.push(line("Agents start fresh from here", "cleared"));
    else if (work) nodes.push(col({ pt: 14, wide: true, key: "reply" }, block("reply now", avatar(app, work.bot, 34), text(work.bot, { size: 15, line: 20.25, weight: 600 }), part("work"))));
    if (!message) previous = undefined;
  }
  const isEmpty = !messages.length && !work;
  const machines = quietOf(app).length > 0 && part("machines");
  return col({ key: `thread ${app.state.channel}`, scroll: "end", grow: 1, basis: 0, wide: true, role: "main", scrolled: ["scrolled"], rest: ["focus", "draft"], drop: ["attach"], label: "Messages" },
    col({ whole: true, wide: true, middle: true, end: !isEmpty, px: 20, pt: 24, pb: 12 },
      isEmpty ? [emptyNode(app), machines] : col({ maxw: WIDE, wide: true, together: true, key: "messages" },
        items.length > size && row({ center: true, wide: true }, button("Show the ones before", ["before"])), nodes, machines)));
}
