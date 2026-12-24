/** Who is in a subchannel and what was said last there, for its card. It asks for it once, and again when the subchannel has something new. */

/** One line without the marks of Markdown, which would be drawn as they are. */
const plain = (text) => text.replace(/^\s*(?:#{1,6}|>|[-*]|```\w*)\s?|\*\*|`/gm, "").replace(/\s+/g, " ").trim().slice(0, 200);

/**
 * @param {any} app
 * @param {() => void} redraw
 */
export function createPeeks(app, redraw) {
  const peeks = new Map(); // by channel, with the `count` of messages that it is of

  return function peek({ id, count }) {
    const known = peeks.get(id) ?? { who: [] };
    if (known.count === count || !count) return known;
    peeks.set(id, { ...known, count });
    app.call("GET /messages", { channel: id }).then((messages) => {
      const said = messages.filter(({ content }) => content.text && !content.child);
      peeks.set(id, { count, opened: messages.filter(({ content }) => content.child).length, who: [...new Set(said.map(({ author }) => author))].slice(0, 3), author: said.at(-1)?.author, text: plain(said.at(-1)?.content.text ?? "") });
      redraw();
    }, () => {}); // the card is still useful without it
    return known;
  };
}
