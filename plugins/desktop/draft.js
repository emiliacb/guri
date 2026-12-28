/** The field of the messages, as createNavigation() wants it. */

/** @param {{ window: any, isClosed: () => boolean, giveBack: (text: string) => void }} options `giveBack` as in createChat() */
export function createDraft({ window, isClosed, giveBack }) {
  return {
    text: () => isClosed() ? "" : window.field("draft").text,
    before: () => window.field("draft").text.slice(0, window.field("draft").before),
    completes: () => window.hasRubric,
    set: (words) => isClosed() ? giveBack(words) : window.write("draft", words),
    /** Puts a word where there was the start of one, or where the cursor is. */
    replace(typed, word) {
      if (isClosed()) return giveBack(word);
      const { text: all, before } = window.field("draft");
      const start = all.slice(0, before - typed.length) + (/^@.*\S$/.test(word) ? `${word} ` : word);
      window.write("draft", start + all.slice(before), start.length);
    },
  };
}
