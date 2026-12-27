import { inField } from "guri/ui";

/** The field where a page is written, which is the one of Rubric in rubric/, or one as the others where there is none for the computer. The program has it, and what it says comes through here. */
export const NOTE = "note"; // its name, as in ui.rs

/** @param {{ window: any, focus: (key: string) => void, within: () => string }} options `within` gives the key of what scrolls around it */
export function createWriter({ window, focus, within }) {
  let isOpen = false;
  let hasKeys = false;
  let hadKeys = false; // since it is open

  return {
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
