/**
 * Changing a message that is already written, in the input. What was written there comes back after. The browser loads this file too.
 */

/** The same that edit() of guri.js lets: it looks at what a message said first, and a command that a person wrote was never changed. */
export const canEdit = ({ person, edited, content: { text, system, child, first, ended } }) => Boolean(text) && !system && !child && !first && !ended && !(person && !edited && text.startsWith("/"));

const CHANGED = 409; // what the gateway answers to who did not have the last version

/**
 * Saves a message over the version that it had.
 * @returns {Promise<any>} the message as somebody else left it before, if this one is not saved because of that
 */
export async function saveText(app, { id, channel }, text, from) {
  try {
    await app.call("PATCH /messages/:id", { id, text, from });
  } catch (error) {
    const last = app.messages(channel).find((one) => one.id === id);
    if (error.status !== CHANGED || !last?.edited) throw error;
    return last;
  }
}

/**
 * @param {object} options
 * @param {any} options.app
 * @param {{ text: () => string, set: (text: string) => void }} options.field
 * @param {() => void} options.redraw
 */
export function createEditing({ app, field, redraw }) {
  const { state } = app;

  function stop() {
    const { draft } = state.editing;
    state.editing = undefined;
    field.set(draft);
  }

  return {
    /** The message that is being changed: its `author`, and what was `draft` in the input. */
    now: () => state.editing,
    start({ id, author, edited, content: { text } }) {
      if (state.editing?.id === id) return;
      state.editing = { id, author, channel: state.channel, versions: edited?.versions ?? 1, text, draft: state.editing?.draft ?? field.text() };
      state.notice = "";
      field.set(text);
    },
    cancel: stop,
    /** With an error the text stays in the input. If somebody else changed it before, theirs is on the screen, and the next time it goes over it. */
    async save(text) {
      const mine = state.editing;
      if (mine.sent) return;
      state.notice = "";
      if (text === mine.text) return stop();
      if (!text.trim()) return void (state.notice = "write something, or press Escape to leave it as it was");
      mine.sent = true;
      try {
        const theirs = await saveText(app, mine, text, mine.versions);
        if (theirs) {
          mine.versions = theirs.edited.versions;
          state.notice = `${theirs.edited.author} changed it before you. Look at it above, and save again to leave yours`;
        } else if (state.editing === mine) stop();
      } catch ({ message }) {
        state.notice = message;
      }
      if (state.editing === mine && !field.text()) field.set(text);
      mine.sent = false;
      redraw();
    },
  };
}
