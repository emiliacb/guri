import { inField } from "guri/ui";

/** The field where a page is written, which is the one of Rubric in rubric/, or one as the others where there is none for the computer. The program has it, and what it says comes through here. */
export const NOTE = "note"; // its name, as in ui.rs

/** @param {{ window: any, focus: (key: string) => void, within: () => string }} options `within` gives the key of what scrolls around it */
export function createWriter({ window, focus, within }) {
  let isOpen = false;
  let hasKeys = false;
  let hadKeys = false; // since it is open
  let begins; // where the cursor goes when it first gets the keys

  return {
    /** The next one that is opened gets the cursor at this letter. */
    beginAt(at) { begins = at; },
    open(text, marks) {
      isOpen = true;
      hadKeys = false;
      if (window.hasRubric) window.openNote(NOTE, text, marks, within());
      else window.write(NOTE, text);
    },
    close() {
      isOpen = hasKeys = false;
      window.forget(NOTE);
    },
    show: (marks) => window.send({ marks }),
    start() {
      hasKeys = hadKeys = true;
      focus(NOTE);
      if (begins !== undefined && window.hasRubric) window.send({ put: { from: begins, to: begins, text: "", n: 0 } });
      begins = undefined;
    },
    replace(from, to, text) {
      if (window.hasRubric) return window.send({ put: { from, to, text, n: window.field(NOTE).n } });
      const old = inField(window.field(NOTE).text);
      window.write(NOTE, old.slice(0, from) + text + old.slice(to));
    },
    /** Gives it the keys where the cursor was, or at the end if there was none. */
    resume() {
      if (!hadKeys) window.send({ last: NOTE });
      this.start();
    },
    hadKeys: () => hadKeys,
    isReady: () => isOpen,
    completes: () => window.hasRubric,
    hasKeys: () => hasKeys,
    text: () => window.field(NOTE).text,
    before() {
      const { text, before } = window.field(NOTE);
      return window.hasRubric ? inField(text).slice(0, before) : inField(text.slice(0, before)); // Rubric counts each line break as one letter
    },
    complete(typed, word) {
      const { text, before, n } = window.field(NOTE);
      const from = before - typed.length;
      if (window.hasRubric) window.send({ put: { from, to: before, text: word, n } });
      else {
        window.write(NOTE, text.slice(0, from) + word + text.slice(before), from + word.length);
        window.onSay({ typed: NOTE });
      }
      focus(NOTE);
    },
    /** The keys went to it, or away from it. */
    keys(has) {
      hasKeys = isOpen && has;
      hadKeys ||= hasKeys;
    },
  };
}
