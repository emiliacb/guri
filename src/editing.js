/**
 * Changing a message that is already written, in the input. What was written there comes back after. The browser loads this file too.
 */

/** The same that edit() of guri.js lets: it looks at what a message said first, and a command that a person wrote was never changed. */
export const canEdit = ({ person, edited, content: { text, system, child, first, ended } }) => Boolean(text) && !system && !child && !first && !ended && !(person && !edited && text.startsWith("/"));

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
        await app.call("PATCH /messages/:id", { id: mine.id, text, from: mine.versions });
        if (state.editing === mine) stop();
      } catch (error) {
        const last = app.messages(mine.channel).find(({ id }) => id === mine.id)?.edited;
        const isLate = error.status === 409 && last;
        if (isLate) mine.versions = last.versions;
        state.notice = isLate ? `${last.author} changed it before you. Look at it above, and save again to leave yours` : error.message;
        if (state.editing === mine && !field.text()) field.set(text);
      }
      mine.sent = false;
      redraw();
    },
  };
}
