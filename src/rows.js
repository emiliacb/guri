/**
 * What a person sees, as rows: what GET /channels, /agents, /statuses and /messages answer, and what GET /events sends again each
 * time that one changes. Every row has an `id`, and none is of a channel that the person is not in.
 */
import { keysOf } from "./config.js";
import { WORKING } from "./db.js";
import { sizesIn } from "./gateway.js";
import { titleOf } from "./view.js";

/**
 * What a machine of a bot does: `starting` is a new one, and `waking` one that starts again with its files. `at` is since when, `text` why it
 * waits, why it failed or that its files are gone, and `again` when it tries again, or when the person can if it `failed`. The times are in milliseconds.
 * @typedef {{ bot: string, channel: number, person: string, state: "starting" | "waking" | "on" | "asleep" | "failed", at?: number, text?: string, again?: number }} Machine
 */

/** How a channel is shown to a person: a private conversation has the name of who it is with. */
export function placeName(guri, path, person) {
  const [first, second, ...inside] = path.split("/");
  const other = second && guri.agentIn(`${first}/${second}`, person);
  return other ? `@${[other.name, ...inside].join("/")}` : `#${path}`;
}

/** The same outside of guri, where nobody knows that a page is a channel. */
export const placeTitle = (guri, path, person) => titleOf(guri.views(), placeName(guri, path, person));

/** What only guri uses of a message. The rest is of the screens, and of the plugins that wrote it. */
const HIDDEN = ["sent", "start", "via", "blocks", "began", "call", "result", "after", "by", "open", "task", "archived", "end"];
function shownOf(guri, content) {
  const images = sizesIn(content.text, guri.images);
  return { ...Object.fromEntries(Object.entries(content).filter(([field]) => !HIDDEN.includes(field))), ...(Object.keys(images).length && { images }) };
}

/** @type {WeakMap<object, { last: number, by: Map<number, { count: number, last: number }> }>} what was counted in each guri */
const counted = new WeakMap();

/**
 * How many messages each channel has, and when the last one was. Only the new ones are counted each time.
 * @param {boolean} [again] one was taken back, so all of them are counted
 */
export function countsOf(guri, again = false) {
  const known = (!again && counted.get(guri)) || { last: 0, by: new Map() };
  for (const { channel, count, last } of guri.sql("SELECT channel, count(*) AS count, max(at) AS last FROM messages WHERE id > ? AND content ->> '$.text' <> '' AND content ->> '$.ended' IS NULL GROUP BY channel", known.last)) {
    known.by.set(channel, { count: count + (known.by.get(channel)?.count ?? 0), last });
  }
  known.last = guri.lastId();
  counted.set(guri, known);
  return known.by;
}

/** @type {WeakMap<object, Machine[]>} what agent/machines said last in each guri */
const machines = new WeakMap();

/** Asks the plugin that has the machines of the bots what each one does now. */
export async function readMachines(guri) {
  try {
    machines.set(guri, await guri.call("agent/machines"));
    guri.onChange();
  } catch (error) { if (!guri.stopped) console.error(`agent/machines: ${error.message}`); }
}

/** The machines that the bots of a channel have there for that person. Nobody gets the ones of another person. */
function machinesOf(guri, person, { id, path }) {
  const bots = guri.botsIn(path);
  const mine = (machines.get(guri) ?? []).filter((one) => one.channel === id && one.person === person && bots.includes(one.bot));
  return mine.length ? { machines: mine.map(({ bot, state, at, text, again }) => ({ bot, state, at, text, again })) } : {};
}

/**
 * What the bots owe in each channel: the first one that works there, the tool that it uses, and the messages that still wait.
 * @returns {{ id: number, bot?: string, type?: string, tool?: string, busy?: boolean, waiting: number[] }[]} by channel
 */
function workRows(guri) {
  const rows = new Map();
  const rowOf = (channel) => rows.get(channel) ?? rows.set(channel, { id: channel, waiting: [] }).get(channel);
  for (const [key, state] of guri.states) {
    for (const { id, asks, channel } of state.waiting) if (asks && id > (guri.reading.get(key) ?? 0)) rowOf(channel).waiting.push(id);
    const work = guri.tasks.next(state);
    if (!work) continue;
    const row = rowOf(work.channel);
    if (!row.bot) Object.assign(row, { bot: state.bot, type: work.type, tool: work.open?.call.name });
    row.busy ||= work.type !== "command";
  }
  return [...rows.values()];
}

/**
 * @param {import("./guri.js").Guri} guri
 * @param {string} person
 * @returns {{ rows: Record<string, { id: any }[]>, messages: (where: string, ...values: any[]) => object[] }} the rows by the name of
 *   their event, in their order, and the messages with a text that fit a condition on messages, as m, oldest first
 */
export function seenBy(guri, person) {
  for (const { name, model } of guri.agents()) if (model) guri.channelId(guri.pathOf(`@${name}`, person)); // a private conversation with each bot, even if it is empty
  const work = workRows(guri);
  const counts = countsOf(guri);
  const news = guri.attention.newsOf(person);
  const busy = new Set(work.filter((row) => row.busy).map(({ id }) => id));
  const channel = guri.channelsOf(person).filter(({ path }) => guri.isIn(person, path))
    .map((row, order) => ({ ...row, ...(busy.has(row.id) && { status: WORKING }), name: placeName(guri, row.path, person), count: 0, ...counts.get(row.id), unseen: news.by.get(row.id) ?? 0, failed: news.failed.get(row.id) ?? 0, ...guri.attention.levels(person, row.path), ...machinesOf(guri, person, row), order }));
  const mine = new Set(channel.map(({ id }) => id));
  for (const row of channel) {
    const task = guri.tasks.rowOf(row.id);
    if (task) row.task = { ...task, from: mine.has(task.from) ? task.from : null, waits: task.waits.filter((id) => mine.has(id)) };
  }
  const accounts = guri.accountsFor(person);

  return {
    rows: {
      channel,
      agent: guri.agents().map(({ name, model, color, profile, status, password }, order) => ({ id: name, name, model, color, profile, status, access: Boolean(password), account: accounts.find(({ bot }) => bot === name), ...(name === person && { keys: keysOf(guri.config, person), away: guri.attention.away.of(person), stickers: guri.stickers.of(person), ways: guri.bridges.waysOf(person).map(({ bridge }) => bridge) }), order })),
      status: guri.statuses().map((one, order) => ({ id: one.name, ...one, busy: one.name === WORKING, order })),
      work: work.filter(({ id }) => mine.has(id)),
      view: guri.views().map((view, order) => ({ id: view.path, ...view, order })),
    },
    reads: (id) => mine.has(id),
    messages: (where, ...values) => guri.find(`m.content ->> '$.text' IS NOT NULL AND (${where})`, ...values)
      .filter(({ channel: id, content }) => mine.has(id) && (!content.child || mine.has(content.child)) && (!content.ended || mine.has(content.ended)))
      .map(({ path: _, said: __, content, ...row }) => ({ ...row, content: shownOf(guri, content) })),
  };
}
