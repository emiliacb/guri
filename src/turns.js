/**
 * What each bot has read in each channel and what it does next there, computed from the messages. types.js says what a State, a Seen and a Work are.
 * Pure functions: they never change what they receive.
 */
const MAX_TURNS = 200; // finished turns a bot keeps in memory

/** What a message said when it was written, which is what decides who answers it. A change of its text wakes nobody. */
export const saidIn = ({ said, content }) => said ?? content.text;
export const isCommand = (message) => message.person && !message.content.quiet && saidIn(message).startsWith("/");
/** Who started a turn, and with what. */
export const askedIn = (rows) => rows.find((row) => row.asks);
/** The last message of a turn that a person just wrote. What a routine sends is of a person too, but it says what `asked` it. */
export const wroteIn = (rows) => rows.findLast((row) => row.asks && row.person && row.content.asked === undefined);

/** @returns {State} the one of a bot that knows nothing of a channel yet */
export const emptyState = (bot, channel) => ({ bot, channel, summary: "", past: [], turn: [], waiting: [] });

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
  const before = askedIn(state.turn) ? state.turn : []; // without who asked it nothing goes on, like when the bot was taken out of the channel in the middle
  const turn = [...before.filter((other) => other.id !== row.id), ...read, row];

  if (text === undefined) return { ...state, turn, waiting };
  if (!row.direct) return { ...state, turn: [], waiting };

  return start === undefined ? { ...state, past: [...state.past, left(turn)].slice(-MAX_TURNS), turn: [], waiting } : { ...state, summary: start, past: [], turn: [], waiting };
}

/** What the next turns get of one, without what a person deleted. With nobody who asked it only its answer is left, as when the messages are read again. */
function left(turn) {
  const rows = turn.filter((row) => !row.gone);
  return rows.length === turn.length || askedIn(rows) ? rows : turn.slice(-1);
}

/** A person deleted a message, and `cut` takes its text out of another one. The turn that has `read` it ends with it, because what its model said comes from there. */
export function without(state, id, read, cut) {
  const mark = (rows) => rows.map((row) => row.id === id ? { ...row, gone: true } : row);
  return { ...state, summary: cut(state.summary), past: state.past.map((turn) => left(mark(turn))), turn: mark(state.turn), waiting: id <= read ? mark(state.waiting) : state.waiting.filter((row) => row.id !== id) };
}

/** The text of a message changed. */
export function amended(state, { id, content, edited, said }) {
  const change = (rows) => rows.map((row) => row.id === id ? { ...row, content, edited, said } : row);
  return { ...state, past: state.past.map(change), turn: change(state.turn), waiting: change(state.waiting) };
}

/**
 * The tools the model asked for in one step.
 * @returns {OpenCall[]}
 */
export const callsOf = (step, rows) => step.content.blocks.filter(({ type }) => type === "tool_use")
  .map((call) => ({ call, row: rows.find((row) => row.content.call === call.id) }));

/**
 * The messages to answer together: the ones of one person, or of any agents for the same one, up to the first of another, or to run in another place. A command goes alone, and so does what a plugin wrote
 * in the name of a person, which has `asked`: like a routine, it is not what they ask now.
 * With a turn for each agent, a few that wake each other would be thousands before they stop.
 * @param {Seen[]} waiting
 * @returns {Seen[]}
 */
function nextBatch(waiting) {
  const first = waiting.find((row) => row.asks);
  const isAlone = (row) => isCommand(row) || (row.person && Boolean(row.content.asked));
  const other = (row) => (row.author !== first.author && (row.person || first.person)) || row.starter !== first.starter || row.host !== first.host || isAlone(row) || isAlone(first);
  const end = waiting.find((row) => row.asks && row !== first && other(row));

  return first ? waiting.filter((row) => !end || row.id < end.id) : [];
}

/**
 * @param {State} state
 * @returns {Work | undefined} nothing when the bot has nothing to do there
 */
export function decide({ channel, turn, waiting }) {
  const rows = askedIn(turn) ? turn : nextBatch(waiting);
  const asked = askedIn(rows);
  const steps = rows.filter((row) => row.content.blocks);
  const read = rows.findLast(({ own }) => own)?.read ?? rows.at(-1)?.id;
  const work = { channel, read, rows, steps: steps.length };

  if (!asked) return undefined;
  if (isCommand(asked)) return { type: "command", ...work };
  for (const open of steps.flatMap((step) => callsOf(step, rows))) {
    if (open.row?.content.result === undefined) return { type: "tool", ...work, open };
  }
  return { type: "step", ...work };
}
