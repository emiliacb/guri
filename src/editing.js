/**
 * Changing a message that is already written, in the input. What was written there comes back after. The browser loads this file too.
 */
import { shownName, shownPlace } from "./who.js";

/** The same that edit() of guri.js lets: it looks at what a message said first, and a command that a person wrote was never changed. One that is `locked` is of somebody else, for a guest. */
export const canEdit = ({ person, edited, locked, content: { text, system, child, first, quiet, sticker } }) => Boolean(text) && !locked && !sticker && !system && !child && !first && !quiet && !(person && !edited && text.startsWith("/"));

/** The same that take() of guri.js lets. What `opens` a chat stays. */
export const canDelete = ({ state }, { author, content: { text, system, child, first, opens } }) => Boolean(text) && author === state.person && !system && !child && !first && !opens;

/** Whether a message has a sticker that the person does not have. */
export const canKeep = (app, { content: { sticker } }) => Boolean(sticker) && !app.me().stickers?.some((one) => one.sticker === sticker);

/** The input has only one kind of line break. */
export const inField = (text) => text.replace(/\r\n?/g, "\n");

const CHANGED = 409; // what the gateway answers to who did not have the last version

/**
 * Saves a message over the version that it had, or a page, which has its own way in `save`.
 * @returns {Promise<any>} the message as somebody else left it before, if this one is not saved because of that
 */
export async function saveText(app, { id, channel, save, last: lastOf = () => app.messages(channel).find((one) => one.id === id) }, text, from) {
  try {
    await (save ? save(text, from) : app.call("PATCH /messages/:id", { id, text, from }));
  } catch (error) {
    const last = await lastOf();
    if (error.status !== CHANGED || !last?.edited) throw error;
    return last;
  }
}

/** What to go on with when a message is changed: what was half `written` there, over the version `from`, or what it says now. */
export const halfOf = ({ state }, { id, edited, content: { text } }) => state.half?.[id] ?? { from: edited?.versions ?? 1, written: text };

/** Keeps what is half written in a message, until it is saved or the person leaves it as it was: then there is no `half`. */
export function keepHalf({ state }, id, half) { state.half = { ...state.half, [id]: half }; }

/** Says that a change was not saved to who is not looking at its message anymore. Its `half` is there. */
export function tellUnsaved(app, channel, problem) {
  app.state.notice = `What you changed in ${shownPlace(app, app.placeName(channel))} was not saved, and it is there when you change that message again. ${problem}`;
}

/**
 * @param {object} options
 * @param {any} options.app
 * @param {{ text: () => string, set: (text: string) => void }} options.field
 * @param {() => void} options.redraw
 */
export function createEditing({ app, field, redraw }) {
  const { state } = app;

  function keep() {
    const { id, versions, text, sent } = state.editing ?? {};
    if (id && !sent) keepHalf(app, id, field.text() === inField(text) ? undefined : { from: versions, written: field.text() });
  }

  function stop() {
    const { draft } = state.editing;
    state.editing = undefined;
    field.set(draft);
  }

  return {
    /** The message that is being changed: its `author`, or its `title` if it is a page, and what was `draft` in the input. */
    now: () => state.editing,
    start(message) {
      const { id, author, title, save, last, content: { text } } = message;
      if (state.editing?.id === id) return;
      keep();
      const { from, written } = halfOf(app, message);
      state.editing = { id, author, title, save, last, channel: state.channel, versions: from, text, draft: state.editing?.draft ?? field.text() };
      state.notice = "";
      field.set(inField(written));
    },
    /** Somebody else can save it meanwhile: the field has the new text, unless something is written in it. */
    follow({ id, edited, content: { text } }) {
      const mine = state.editing;
      if (mine.sent || mine.id !== id || mine.text === text || field.text() !== inField(mine.text)) return;
      Object.assign(mine, { text, versions: edited.versions });
      field.set(inField(text));
    },
    /** Goes to something else: what is half written waits there. */
    leave() {
      keep();
      stop();
    },
    cancel() {
      keepHalf(app, state.editing.id);
      stop();
    },
    /** With an error the text stays in the input. If somebody else changed it before, theirs is on the screen, and the next time it goes over it. */
    async save(text) {
      const mine = state.editing;
      if (mine.sent) return;
      state.notice = "";
      if (text === inField(mine.text)) return this.cancel();
      if (!text.trim() && !mine.save) return void (state.notice = "write something, or press Escape to leave it as it was");
      mine.sent = true;
      let problem;
      try {
        const theirs = await saveText(app, mine, text, mine.versions);
        if (theirs) {
          mine.versions = theirs.edited.versions;
          problem = `${shownName(app, theirs.edited.author)} changed it before you`;
          state.notice = `${problem}. Look at it above, and save again to leave yours`;
        } else {
          keepHalf(app, mine.id);
          if (state.editing === mine) stop();
        }
      } catch ({ message }) {
        state.notice = problem = message;
      }
      if (problem && state.editing !== mine) {
        keepHalf(app, mine.id, { from: mine.versions, written: text });
        tellUnsaved(app, mine.channel, problem);
      } else if (problem && !field.text()) field.set(text);
      mine.sent = false;
      redraw();
    },
  };
}

/**
 * Where the cursor goes when what was written is another text, so it stays in the same words: in its line, if that one is still there.
 * If not, it keeps its place in what is the same at the start and at the end, which are cut at a space, and in what changed it goes to its
 * start. So it is never inside an emoji.
 */
export function cursorIn(old, next, at) {
  const [row, column] = ((before) => [before.length - 1, before.at(-1).length])(old.slice(0, at).split("\n"));
  const [line, lines] = [old.split("\n")[row], next.split("\n")];
  const [same] = lines.flatMap((one, i) => one === line && line.trim() ? [i] : []).sort((a, b) => Math.abs(a - row) - Math.abs(b - row));
  if (same !== undefined) return lines.slice(0, same).reduce((sum, one) => sum + one.length + 1, column);
  let [from, kept] = [0, 0];
  while (from < old.length && old[from] === next[from]) from++;
  while (kept < Math.min(old.length, next.length) - from && old.at(-1 - kept) === next.at(-1 - kept)) kept++;
  if (from < old.length || from < next.length) {
    while (from && !/\s/.test(old[from - 1])) from--;
    while (kept && !/\s/.test(old[old.length - kept])) kept--;
  }
  if (at <= from) return at;
  return at >= old.length - kept ? at + next.length - old.length : from;
}
