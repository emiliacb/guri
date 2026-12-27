import { inField } from "guri/ui";

/** The field where a page is written, which is the one of Rubric in rubric/. The program has it, and what it says comes through here. */
export const NOTE = "note"; // its name, as in ui.rs

/** @param {{ window: any, focus: (key: string) => void, within: () => string }} options `within` gives the key of what scrolls around it */
export function createWriter({ window, focus, within }) {
  let isOpen = false;
  let hasKeys = false;

  return {
    open(text, marks) {
      isOpen = true;
      window.openNote(NOTE, text, marks, within());
    },
    close() {
      isOpen = hasKeys = false;
      window.forget(NOTE);
    },
    show: (marks) => window.send({ marks }),
    start() {
      hasKeys = true;
      focus(NOTE);
    },
    isReady: () => isOpen,
    hasKeys: () => hasKeys,
    text: () => window.field(NOTE).text,
    /** The program counts each line break as one letter. */
    before: () => inField(window.field(NOTE).text).slice(0, window.field(NOTE).before),
    complete(typed, word) {
      const { before, n } = window.field(NOTE);
      window.send({ put: { from: before - typed.length, to: before, text: word, n } });
      focus(NOTE);
    },
    /** The keys went to it, or away from it. */
    keys(has) { hasKeys = isOpen && has; },
  };
}
