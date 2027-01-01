/** The field of the messages, as createNavigation() wants it. */

/** How many letters two texts have the same, from one of their ends. */
function sameFrom(one, other, letterOf, most = Math.min(one.length, other.length)) {
  let at = 0;
  while (at < most && letterOf(one, at) === letterOf(other, at)) at++;
  return at;
}

/** @param {{ window: any, isClosed: () => boolean, giveBack: (text: string) => void, redraw: () => void }} options `giveBack` as in createChat() */
export function createDraft({ window, isClosed, giveBack, redraw }) {
  const own = crypto.randomUUID(); // the next workspace has the same field of the program, and gets nothing of this one

  /** The cursor stays with its letter. */
  function swap(from, to, text) {
    if (isClosed()) return;
    const { text: was, before } = window.field("draft");
    window.write("draft", was.slice(0, from) + text + was.slice(to), before >= to ? before + text.length - (to - from) : Math.min(before, from), { from, to, text, was, own });
    redraw(); // the program does not say what the person did not type
  }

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
    swap,
    /** A letter was on its way when swap() put something: it goes in the text of now, after that letter, unless what it takes the place of was changed. */
    late({ from, to, text, was, own: whose }) {
      if (whose !== own) return;
      const now = window.field("draft").text;
      const start = sameFrom(was, now, (all, i) => all[i]);
      const end = sameFrom(was, now, (all, i) => all.at(-1 - i), Math.min(was.length, now.length) - start);
      const more = now.length - was.length;
      if (from >= was.length - end) swap(from + more, to + more, text);
      else if (to <= start) swap(from, to, text);
      else if (from === to) swap(now.length - end, now.length - end, text);
    },
  };
}
