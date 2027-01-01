/**
 * What a person sees, as rows: what GET /channels, /agents and /messages answer, and what GET /events sends again each
 * time that one changes. Every row has an `id`, and none is of a channel that the person is not in.
 */
import { colorsOf, keysOf, sidebarsOf } from "./config.js";
import { SAVED, WORKING, opens } from "./db.js";
import { viewWith } from "./favorites.js";
import { sizesIn } from "./gateway.js";
import { missingKey } from "./reading.js";
import { CLOSED } from "./sealed.js";
import { shownName, shownPlace } from "./who.js";

/**
 * What a machine of a bot does: `starting` is a new one, and `waking` one that starts again with its files. `at` is since when, `text` why it
 * waits, why it failed or that its files are gone, and `again` when it tries again, or when the person can if it `failed`. One that is on has in `until` when it stops by itself, and then guri asks again what they do. The times are in milliseconds, and `host` is where it is.
 * @typedef {{ bot: string, channel: number, person: string, state: "starting" | "waking" | "on" | "asleep" | "failed", at?: number, text?: string, again?: number, until?: number, host?: string, warning?: string }} Machine `warning` is what its person has to know of it, however it is now
 */

/** How a channel is shown to a person: a private conversation has the name of who it is with. */
export function placeName(guri, path, person) {
  const [first, second, ...inside] = path.split("/");
  const other = second && guri.agentIn(`${first}/${second}`, person);
  return other ? `@${[other.name, ...inside].join("/")}` : `#${path}`;
}

/** The same outside of guri, where nobody knows that a page is a channel. */
export const placeTitle = (guri, path, person) => shownPlace(guri, placeName(guri, path, person));

/** What only guri uses of a message. The rest is of the screens, and of the plugins that wrote it. */
const HIDDEN = ["sent", "start", "via", "blocks", "began", "inside", "call", "result", "after", "by", "cut", "open", SAVED, "archived", "end", "added", "from", "host"];
function shownOf(guri, content, reads, isSeen) {
  if (content.closed) return { text: CLOSED, system: true };
  const images = sizesIn(content.text, guri.images);
  const { answer } = content.offer ?? {};
  const { about, does, path } = content.attached ?? {};
  return { ...Object.fromEntries(Object.entries(content).filter(([field]) => !HIDDEN.includes(field))), ...(path && { attached: { about, does, path } }), ...(opens({ content }) && { opens: true }), ...(content.quote && { quote: guri.quotes.shown(content.quote, isSeen) }), ...(answer && !reads(answer.channel) && { offer: { ...content.offer, answer: { ...answer, channel: undefined } } }), ...(Object.keys(images).length && { images }) };
}

const LONGEST_MS = 2 ** 31 - 1; // a timer of more than this ends at once

/** Asks the plugins that have the machines of the bots what each one does now, which is kept in `guri.machines`, who can use them and how many there can be. */
export async function readMachines(guri) {
  try {
    await guri.hosts.readPeople();
    guri.machines = await guri.call("agent/machines");
    await guri.hosts.readRooms();
    guri.onChange();
    clearTimeout(guri.sleeping);
    const next = Math.min(...guri.machines.map(({ until }) => until).filter(Boolean)) - Date.now();
    if (next < Infinity) guri.sleeping = setTimeout(() => readMachines(guri), Math.max(100, Math.min(next, LONGEST_MS))).unref();
  } catch (error) { if (!guri.stopped) console.error(`agent/machines: ${error.message}`); }
  guri.pump(); // also if it fails, or what waits for a machine would wait forever
}

/** The machines that the bots of a channel have there for that person. Nobody gets the ones of another person. */
function machinesOf(guri, person, { id, path }) {
  const bots = guri.botsIn(path);
  const mine = guri.machines.filter((one) => one.channel === id && one.person === person && guri.hosts.isTheirs(one) && bots.includes(one.bot));
  return mine.length ? { machines: mine.map(({ bot, state, at, text, again, host }) => ({ bot, state, at, text, again, host })) } : {};
}

/**
 * What the bots owe in each channel: the first one that works there, the tool that it uses, or why it is `queued`, `since` when its turn began, and the messages that still wait, without the one that opened a chat, which is what the chat is.
 * @returns {{ id: number, bot?: string, type?: string, tool?: string, queued?: import("./machines.js").Queued, since?: number, busy?: boolean, waiting: number[] }[]} by channel
 */
function workRows(guri) {
  const rows = new Map();
  const rowOf = (channel) => rows.get(channel) ?? rows.set(channel, { id: channel, waiting: [] }).get(channel);
  for (const [key, state] of guri.states) {
    for (const { id, asks, channel, content } of state.waiting) if (asks && !opens({ content }) && id > (guri.reading.get(key) ?? 0)) rowOf(channel).waiting.push(id);
    const work = guri.chats.next(state);
    if (!work) continue;
    const row = rowOf(work.channel);
    const queued = guri.isWorking(key) ? undefined : guri.queueOf(key);
    if (!row.bot || (row.queued && !queued)) Object.assign(row, { bot: state.bot, type: work.type, tool: work.open?.call.name, queued, since: queued ? undefined : guri.beganOf(key) });
    row.busy ||= !queued && work.type !== "command";
  }
  return [...rows.values()];
}

/** What a chat that waits for somebody says to who looks. What it asks them is in its `needs`. */
function stepOf(guri, { state, on, by }, person) {
  if (on !== person) return `Waiting for ${shownName(guri, on)}`;
  return state === "needs" ? "" : by === person ? "Waiting for you" : `${shownName(guri, by)} asked you for this`;
}

/**
 * @param {import("./guri.js").Guri} guri
 * @param {string} person
 * @returns {{ rows: Record<string, { id: any }[]>, messages: (where: string, ...values: any[]) => object[] }} the rows by the name of
 *   their event, in their order, and the messages with a text that fit a condition on messages, as m, oldest first
 */
export function seenBy(guri, person) {
  const isGuest = guri.people.isGuest(person);
  if (!isGuest) for (const { name, model } of guri.agents()) if (model) guri.channelId(guri.pathOf(`@${name}`, person)); // a private conversation with each bot, even if it is empty
  const work = workRows(guri);
  const counts = guri.attention.countsOf(person);
  /** A guest only knows of who is where they are. */
  const agentsIn = (path) => isGuest ? Object.fromEntries(Object.entries(guri.attention.agentsIn(path) ?? {}).filter(([bot]) => guri.botsIn(path).includes(bot))) : guri.attention.agentsIn(path);
  const membersOf = guri.members.rows(person);
  const busy = new Set(work.filter((row) => row.busy).map(({ id }) => id));
  const channel = guri.channelsOf(person).filter(({ path }) => guri.isIn(person, path) && !guri.holdsPages(path))
    .map((row, order) => ({ ...row, ...(busy.has(row.id) && { status: WORKING }), name: placeName(guri, row.path, person), count: 0, unseen: 0, failed: 0, notifies: false, ...counts.get(row.id), ...guri.attention.levels(person, row.path), agents: agentsIn(row.path), ...membersOf(row.path), ...machinesOf(guri, person, row), source: guri.quotes.sourceOf(row.id), byBot: guri.chats.isByBot(row.id) || undefined, order }));
  const mine = new Set(channel.map(({ id }) => id));
  for (const row of channel) {
    const progress = guri.chats.rowOf(row.id);
    if (progress) row.progress = { ...progress, ...(progress.on && { step: stepOf(guri, progress, person) }), from: mine.has(progress.from) ? progress.from : null, waits: progress.waits.filter((id) => mine.has(id)) };
  }
  const hearers = guri.offers.inEach(channel, person);
  for (const row of channel) if (hearers.has(row.id)) row.hearers = hearers.get(row.id);
  const hosts = guri.hosts.of(person);
  for (const row of channel.filter(({ path }) => guri.botsIn(path).length)) {
    const host = guri.hosts.inChannel(person, row);
    if (hosts.length > 1 || !guri.hosts.isUsable(host, person)) Object.assign(row, { host, instead: guri.hosts.instead(person, row) });
  }
  const runs = guri.hosts.usual(person); // where what is written with no place picked yet runs
  const host = hosts.length > 1 || !guri.hosts.isUsable(runs, person) ? runs : undefined;
  const accounts = guri.accountsFor(person);
  const reads = (id) => mine.has(id);
  const isSeen = ({ channel: id, path, at, content }) => mine.has(id) && (!content.child || mine.has(content.child)) && at >= guri.sessions.sinceOf(path, person);
  const shown = (messages) => messages.filter(isSeen)
    .map(({ path: _, said: __, content, ...row }) => ({ ...row, content: shownOf(guri, content, reads, isSeen) }));
  /** The same as isSeen() for a query, so that what is hidden does not count for a limit. */
  const seenWhere = () => {
    const since = channel.map(({ id, path }) => [id, guri.sessions.sinceOf(path, person)]).filter(([, at]) => at);
    return [`(m.content ->> '$.child' IS NULL OR m.content ->> '$.child' IN (SELECT value FROM json_each(?))) AND m.at >= coalesce((SELECT value FROM json_each(?) WHERE key = m.channel), 0)`, JSON.stringify([...mine]), JSON.stringify(Object.fromEntries(since))];
  };

  const isKnown = ({ name, model }) => !isGuest || name === person || channel.some(({ path }) => model ? guri.botsIn(path).includes(name) : guri.isIn(name, path));

  const views = () => guri.views().filter(({ path }) => guri.can({ person }, guri.paths.get(path).by));
  const sidebars = () => {
    const { places, favorites, usual } = sidebarsOf(guri.config, person);
    return { places, usual: reads(usual) ? usual : undefined, favorites: favorites.filter((one) => typeof one === "number" ? reads(one) : viewWith(views(), one)) };
  };

  return {
    rows: {
      channel,
      agent: guri.agents().filter(isKnown).map(({ name, fullname, model, color, picture, profile, status, password }, order) => ({ id: name, name, fullname, since: guri.sessions.nameSince(name), model, color, picture, profile, status, access: Boolean(password), account: accounts.find(({ bot }) => bot === name), lacks: missingKey(guri, model), ...(name === person && { hosts, host, instead: guri.hosts.instead(person), keys: keysOf(guri.config, person), sidebars: sidebars(), colors: colorsOf(guri.config, person), away: guri.attention.away.of(person), stickers: guri.stickers.of(person), additions: guri.additions(person), voice: guri.voiceOf(person), ways: guri.bridges.waysOf(person).map(({ bridge }) => bridge) }), order })),
      work: work.filter(({ id }) => mine.has(id)),
      view: views().map((view, order) => ({ id: view.path, ...view, order })),
    },
    reads,
    messages: (where, ...values) => shown(guri.find(`m.content ->> '$.text' IS NOT NULL AND (${where})`, ...values)),
    /** As messages(), but only the last `most` of them, or with `first` the first ones. Only those are read. */
    page(where, values, most, first) {
      const [isSeen, ...given] = seenWhere();
      return shown(guri.find(`m.id IN (SELECT m.id FROM messages m WHERE m.content ->> '$.text' IS NOT NULL AND (${where}) AND ${isSeen} ORDER BY m.id ${first ? "" : "DESC"} LIMIT ${most})`, ...values, ...given));
    },
    /** The ones that have some words, in a channel or in all of them: the search looks only where the person reads. */
    search: (words, { channel, ...which }) => shown(guri.search(words, channel ? [channel] : [...mine], { ...which, test: isSeen })),
  };
}

/**
 * A part of a conversation, or of all of them without a channel: the last ones, the ones before or after an id, or the ones around it.
 * @param {ReturnType<typeof seenBy>} seen
 * @param {number | undefined} channel
 * @param {{ after?: unknown, before?: unknown, around?: unknown }} ids
 * @param {number} most
 */
export function partOf(seen, channel, { after, before, around }, most) {
  const given = (value) => value === undefined || value === "" ? undefined : Number(value);
  const page = (bounds, size, first) => {
    const wanted = [channel ? ["m.channel = ?", channel] : ["m.channel IN (SELECT value FROM json_each(?))", JSON.stringify(seen.rows.channel.map((row) => row.id))], ...bounds].filter(([, value]) => value !== undefined);
    return seen.page(wanted.map(([where]) => where).join(" AND "), wanted.map(([, value]) => value), size, first);
  };
  if (given(around) !== undefined) return [...page([["m.id <= ?", given(around)]], most / 2), ...page([["m.id > ?", given(around)]], most / 2, true)];
  return page([["m.id > ?", given(after)], ["m.id < ?", given(before)]], most, given(after) !== undefined);
}

/** What is inside a private conversation, of one level: the last one where somebody wrote goes first. The order that a person gives them lasts until the next message. */
export function byTime(level) {
  const moved = Math.max(0, ...level.map(({ position = 0 }) => position));
  const isByHand = level.every(({ last }) => last <= moved);
  const placeOf = ({ position, last }) => isByHand ? position ?? last : last;
  return level.sort((a, b) => placeOf(b) - placeOf(a));
}

/**
 * The channels inside another one: the last one where somebody wrote goes first, until somebody gives them an order. Then the new ones go at the end.
 * place() numbers the ones that it orders from 0. Older data can have all the channels numbered at once, where a level in the order of its paths is one that nobody ordered.
 */
export function byActivity(level) {
  const placed = level.filter(({ position }) => position !== undefined).sort((a, b) => a.position - b.position);
  const isByHand = placed[0]?.position === 0 || placed.some(({ path }, i) => path < placed[i - 1]?.path);
  const placeOf = ({ position }) => isByHand ? position ?? Number.MAX_SAFE_INTEGER : 0;
  return level.sort((a, b) => placeOf(a) - placeOf(b) || b.last - a.last);
}
