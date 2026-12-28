/** Answering one message: it is chosen before anything is written, and what is written next quotes it, there or in its thread. The browser loads this file too. */
import { mapLinks } from "./links.js";
import { plainText } from "./markdown.js";
import { byId } from "./view.js";

/** What is seen of a message where there is only room for a line. */
export const previewOf = (text) => plainText(mapLinks(text, ({ words }) => words).replace(/\[image [^\]]*\]/g, "[image]"));

/** What is seen of the message that another one quotes. */
export const quotedText = ({ text }) => text === undefined ? "This message is not available" : previewOf(text) || "…";

/** Who wrote the one that is answered, over the field. */
export const answeredIn = ({ called, thread }) => `${thread ? "Thread · " : ""}${called}`;

/** @param {{ app: any }} options */
export function createQuoting({ app }) {
  const { state } = app;

  /** The message that is answered, only while its conversation is the one on the screen. It goes away if somebody takes the message back. */
  function now() {
    const { id, channel, thread } = state.quoting ?? {};
    const message = channel === state.channel && byId(app.messages(channel), id);
    return message ? { id, author: message.author, called: message.called, text: message.content.text, thread } : undefined;
  }

  return {
    now,
    start({ id, channel }, thread) { state.quoting = { id, channel, thread }; },
    leave() { state.quoting = undefined; },
    /** What goes with the message that is being sent, which is the only one that quotes it. */
    take() {
      const quoted = now();
      if (quoted) state.quoting = undefined;
      return quoted && { id: quoted.id, channel: state.channel, thread: quoted.thread };
    },
  };
}
