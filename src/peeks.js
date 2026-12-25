/** Who is in a channel inside another and what was said last there, for its card. It is asked for once, and again when that channel has something new. The browser loads this file too. */
import { plainText } from "./markdown.js";

/**
 * @param {any} app
 * @param {() => void} redraw
 */
export function createPeeks(app, redraw) {
  const peeks = new Map(); // by channel, with the `count` of messages that it is of

  return function peek({ id, count }) {
    const known = peeks.get(id) ?? { who: [], opened: 0 };
    if (known.count === count || !count) return known;
    peeks.set(id, { ...known, count });
    app.call("GET /messages", { channel: id }).then((messages) => {
      const said = messages.filter(({ content }) => content.text && !content.child);
      peeks.set(id, { count, opened: messages.filter(({ content }) => content.child).length, who: [...new Set(said.map(({ author }) => author))].slice(0, 3), author: said.at(-1)?.author, text: plainText(said.at(-1)?.content.text ?? "").slice(0, 200) });
      redraw();
    }, () => {}); // the card is still useful without it
    return known;
  };
}
