/**
 * The tasks: channels with a goal, where one agent does one thing for a person, inside their private conversation. An agent opens one for
 * another one, or for itself, and the result goes back once, as a message, to the channel where it was asked.
 *
 * There is nothing to keep of a task but its messages. The first one, with `task`, is what it was asked, and what each state is comes
 * from there and from the last thing that its agent said: with `end` it said how it ended.
 */
import { Fatal } from "./db.js";
import { askedIn } from "./turns.js";

const MAX_CHAIN = 20; // tasks that led one to another, without a person in between

/** @typedef {{ done: string }} End how an agent said that its task ended */
/** @typedef {{ channel: number, agent: string, opening: import("./guri.js").Message, rows: import("./guri.js").Message[] }} Task `rows` are its messages with a text */
/** @param {import("./guri.js").Guri} guri */
export function createTasks(guri) {
  /** @type {Map<number, Task>} by channel */
  const known = new Map();

  /** Reads again the messages of a channel, if it is a task. */
  function read(channel) {
    const rows = guri.find("c.id = ? AND m.content ->> '$.text' IS NOT NULL", channel);
    const opening = rows.find(({ content }) => content.task);
    if (opening) known.set(channel, { channel, agent: guri.botsIn(opening.path)[0], opening, rows });
  }
  for (const { channel } of guri.sql("SELECT DISTINCT channel FROM messages WHERE content -> '$.task' IS NOT NULL")) read(channel);

  const nameOf = (channel) => guri.channelPath(channel).split("/").slice(2).join("/");
  /** The last thing that somebody asked the agent. The result of another task is not a reason to open again one that is over. */
  const lastAsk = ({ agent, opening, rows }) => rows.findLast((row) => row === opening || (row.author !== agent && !row.content.system && !row.content.ended));

  /** Tells who opened a task how it ended, once each time that it ends. */
  function tell(channel, how) {
    const task = known.get(channel);
    const { id, content: { task: { from } } } = task.opening;
    if ((guri.find("m.content ->> '$.ended' = ?", channel).at(-1)?.id ?? 0) > lastAsk(task).id) return;
    const { goal } = guri.channelRows().find((row) => row.id === channel);
    guri.dispatch({ channel: from, author: task.agent, content: { text: `The task ${nameOf(channel)}, with the goal "${goal}", ${how}`, ended: channel, sent: true, asked: id } });
  }

  function open({ agent, goal, text, name }, { bot, starter, channel: from, work }) {
    const doer = String(agent ?? bot).replace(/^@/, "");
    if (!starter) throw new Fatal("only what a person asked for can have tasks");
    if (!guri.agent(doer)?.model) throw new Fatal(`there is no bot called ${doer}`);
    guri.needAccounts(starter, [doer]);
    const { id: asked } = askedIn(work.rows);
    if (chainOf(asked) >= MAX_CHAIN) throw new Fatal(`${MAX_CHAIN} tasks led to this one. Ask the person before you go on`);

    const words = String(name ?? goal).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z0-9]+/g)?.slice(0, 5).join(" ").slice(0, 40).trim() ?? "task";
    const above = guri.pathOf(`@${doer}`, starter);
    let path = `${above}/${words}`;
    for (let i = 2; guri.exists(path); i++) path = `${above}/${words} ${i}`;
    // Together, so closing in the middle does not leave a channel without what has to be done in it.
    const channel = guri.db.transaction(() => {
      guri.channelId(above);
      const id = guri.channelId(path);
      guri.sql("UPDATE channels SET goal = ? WHERE id = ?", String(goal), id);
      guri.dispatch({ channel: from, author: bot, content: { text: "opened a task", child: id } });
      guri.dispatch({ channel: id, author: bot, content: { text: String(text), sent: true, asked, task: { from } } });
      return id;
    })();
    guri.pump();
    return { channel, path };
  }

  /** How many tasks led to a message since a person wrote. */
  function chainOf(id) {
    const [message] = id ? guri.find("m.id = ?", id) : [];
    if (!message || message.person) return 0;
    return chainOf(message.content.asked ?? message.read) + (message.content.task ? 1 : 0);
  }

  return {
    open,
    has: (channel) => known.has(channel),
    /** Who has to know how a task ended. */
    openerOf: (channel) => known.get(channel)?.opening.author,
    /** A message was saved or changed. */
    changed({ channel, content }) { if (content.task || (known.has(channel) && content.text !== undefined)) read(channel); },
    /** The agent of a task said how it ended. */
    ended(channel, { done }) { if (done !== undefined) tell(channel, `is done: ${done}`); },
  };
}

/** The paths of the tasks, which createPaths() adds to the others. */
export function tasksPaths(guri) {
  /** An end is of the task where the bot is, and it counts when its answer ends. */
  const ending = (end) => (input, { channel }) => {
    if (!guri.tasks.has(channel)) throw new Error("this channel is not a task: say it in your answer");
    return { text: "Saved.", end: end(input) };
  };
  return {
    "POST /tasks": {
      by: "bot", params: ["goal", "text", "agent?", "name?"], help: "open a task for an agent",
      call: '{goal, text, agent?, name?}: opens a task for an agent, or for yourself without one, in a channel of its own that the person who asks sees. goal is what has to be true to end it, in one sentence. text is all that it needs to know: whoever does it is new there and knows nothing of this conversation. name is of two or three words. Its result comes back here as a message when it ends, so end your answer and do not wait for it.',
      run(input, who) {
        const { channel, path } = guri.tasks.open(input, who);
        return `Opened ${path}, with the id ${channel}.`;
      },
    },
    "task/done": { by: "bot", params: ["result?"], help: "say that the goal of a task is met", call: "{result}: in a task, says that its goal is met. result is all that goes back to who asked for it: write there what they need.", run: ending(({ result = "" }) => ({ done: String(result) })) },
  };
}
