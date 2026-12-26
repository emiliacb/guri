/** Answering one message: it is chosen before anything is written, and what is written next quotes it. The browser loads this file too. */
import { plainText } from "./markdown.js";
import { byId } from "./view.js";

/** What is seen of the message that another one quotes, in a line. */
export const quotedText = ({ text }) => text === undefined ? "This message is not available" : plainText(text.replace(/\[image [^\]]*\]/g, "(image)")) || "…";

/** @param {{ app: any }} options */
export function createQuoting({ app }) {
  const { state } = app;

  /** The message that is answered, only while its conversation is the one on the screen. It goes away if somebody takes the message back. */
  function now() {
    const { id, channel } = state.quoting ?? {};
    const message = channel === state.channel && byId(app.messages(channel), id);
    return message ? { id, author: message.author, text: message.content.text } : undefined;
  }

  return {
    now,
    start({ id, channel }) { state.quoting = { id, channel }; },
    leave() { state.quoting = undefined; },
    /** What goes with the message that is being sent, which is the only one that quotes it. */
    take() {
      const quoted = now();
      if (quoted) state.quoting = undefined;
      return quoted && { id: quoted.id, channel: state.channel };
    },
  };
}
