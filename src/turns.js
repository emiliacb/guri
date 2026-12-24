/**
 * What each bot has read and what it does next, computed from the messages. guri.js says what a State, a Seen and a Work are.
 * Pure functions: they never change what they receive.
 */
const MAX_TURNS = 200; // finished turns a bot keeps in memory

/** What a message said when it was written, which is what decides who answers it. A change of its text wakes nobody. */
export const saidIn = ({ said, content }) => said ?? content.text;
export const isCommand = (message) => message.person && saidIn(message).startsWith("/");
/** Who started a turn, and with what. */
export const askedIn = (rows) => rows.find((row) => row.asks);

/** @type {State} */
export const EMPTY = { places: {}, turn: [], waiting: [] };

/**
 * @param {State} state
 * @param {Seen} row
 * @returns {State}
 */
export function reduce(state, row) {
  if (!row.own) return { ...state, waiting: [...state.waiting, row] };

  const { text, start } = row.content;
  // A message can arrive while the bot works, so its place is where it was read and not where it was saved.
  const read = state.waiting.filter((other) => other.id <= row.read);
  const waiting = state.waiting.filter((other) => other.id > row.read);
  const turn = [...state.turn.filter((other) => other.id !== row.id), ...read, row];

  if (text === undefined) return { ...state, turn, waiting };
  if (!row.direct) return { ...state, turn: [], waiting };

  const before = state.places[row.channel] ?? { summary: "", past: [] };
  const place = start === undefined
    ? { ...before, past: [...before.past, turn].slice(-MAX_TURNS) }
    : { summary: start, past: [] };
  return { places: { ...state.places, [row.channel]: place }, turn: [], waiting };
}

/** The text of a message changed. */
export function amended(state, { id, content, edited, said }) {
  const change = (rows) => rows.map((row) => row.id === id ? { ...row, content, edited, said } : row);
  const places = Object.fromEntries(Object.entries(state.places).map(([channel, place]) => [channel, { ...place, past: place.past.map(change) }]));
  return { places, turn: change(state.turn), waiting: change(state.waiting) };
}

/**
 * The tools the model asked for in one step.
 * @returns {OpenCall[]}
 */
export const callsOf = (step, rows) => step.content.blocks.filter(({ type }) => type === "tool_use")
  .map((call) => ({ call, row: rows.find((row) => row.content.call === call.id) }));

/**
 * The messages to answer together: those of one person in one channel, up to the first of another. A command goes alone.
 * @param {Seen[]} waiting
 * @returns {Seen[]}
 */
function nextBatch(waiting) {
  const first = waiting.find((row) => row.asks);
  const other = (row) => row.channel !== first.channel || row.author !== first.author || isCommand(row) || isCommand(first);
  const end = waiting.find((row) => row.asks && row !== first && other(row));

  return first ? waiting.filter((row) => !end || row.id < end.id) : [];
}

/**
 * @param {State} state
 * @returns {Work | undefined} nothing when the bot has nothing to do
 */
export function decide({ turn, waiting }) {
  const rows = turn.length ? turn : nextBatch(waiting);
  const asked = rows.find((row) => row.asks);
  const steps = rows.filter((row) => row.content.blocks);
  const read = turn.at(-1)?.read ?? rows.at(-1)?.id;
  const work = { channel: asked?.channel, read, rows, steps: steps.length };

  if (!asked) return undefined;
  if (isCommand(asked)) return { type: "command", ...work };
  for (const open of steps.flatMap((step) => callsOf(step, rows))) {
    if (open.row?.content.result === undefined) return { type: "tool", ...work, open };
  }
  return { type: "step", ...work };
}
