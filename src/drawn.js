/**
 * Which messages of a long conversation are drawn by a screen that counts them, the window and the terminal: some of them, at the end or around what the person went to.
 * The browser loads this file too.
 */

export const PAGE = 150; // how many messages are drawn, and how many more when the person gets near the first one or the last one
const MOST = 2 * PAGE; // how many are drawn at once: more at one end take as many from the other

/** The ones of the items to draw: `size` of them up to the message `until`, or the last ones. */
export function drawnOf(items, size, until) {
  const at = until === undefined ? 0 : items.findLastIndex(({ message }) => message && message.id <= until) + 1;
  const end = at || items.length;
  return { from: Math.max(0, end - size), to: end };
}

/** @param {{ app: any, redraw: () => void, center: any, beside: () => any, end: () => void }} options `center` is the one of createNavigation(), and `end` scrolls to the end of what is drawn */
export function createDrawn({ app, redraw, center, beside, end }) {
  let channel; // the one on the screen
  let size = PAGE;
  let until; // the last one that is drawn, or none at the end
  let asking = false; // for more of the conversation
  let chosen; // the last message or thing that was chosen
  let found = center.found();
  let keeps = 0; // times that more or other messages were drawn, when a screen has to hold what is read

  function slice(messages = app.messages(channel)) {
    const { from, to } = drawnOf(messages.map((message) => ({ message })), size, until);
    return [from, to];
  }

  return {
    /** The conversation that is on the screen from now on, at its end. */
    of(id) {
      [channel, size, until] = [id, PAGE, undefined];
      return id;
    },
    slice,
    /** The same of what threadTree() draws, which has other items than messages. */
    cut: (items) => { const { from, to } = drawnOf(items, size, until); return items.slice(from, to); },
    /** What threadTree() has to know. With a row of a view beside it, what is above and below is not asked for. */
    how: () => ({ size, until, keeps, above: !beside() && app.hasOlder(channel), below: !beside() && app.hasNewer(channel) }),
    /**
     * Draws around the message that the arrows or a search went to, if it is not drawn.
     * @returns {boolean} whether what was drawn is not here any more, and it is the end now
     */
    bring(messages) {
      const isLost = until !== undefined && messages.length > 0 && !messages.some(({ id }) => id === until);
      if (isLost) [size, until] = [PAGE, undefined];
      const next = center.chosen();
      if (next === chosen && found === center.found()) return isLost;
      [chosen, found] = [next, center.found()];
      const at = messages.findIndex(({ id }) => `message ${id}` === next);
      const [from, to] = slice(messages);
      if (at < 0 || (at >= from && at < to)) return isLost;
      size = PAGE;
      until = messages[at + PAGE / 2]?.id ?? (app.hasNewer(channel) ? messages.at(-1).id : undefined);
      return isLost;
    },
    /** More is drawn above, or below with `isBelow`, and asked for if it is not here. */
    async more(isBelow) {
      const here = channel;
      const [from, to] = slice();
      const isShort = isBelow ? to + PAGE > app.messages(here).length && app.hasNewer(here) : from < PAGE && app.hasOlder(here);
      if (isShort && !beside()) {
        if (asking) return;
        asking = true;
        await (isBelow ? app.newer : app.older)(here);
        asking = false;
        if (channel !== here) return;
      }
      const messages = app.messages(here);
      const [first, after] = slice(messages);
      size = Math.min(MOST, size + Math.min(PAGE, isBelow ? messages.length - after : first));
      if (isBelow) until = messages[after + PAGE]?.id ?? (app.hasNewer(here) ? messages.at(-1).id : undefined);
      else if (size === MOST) until = messages[Math.max(0, first - PAGE) + MOST - 1]?.id ?? until;
      keeps++;
      redraw();
    },
    /** Shows the end of the conversation. */
    async toEnd() {
      await app.latest(channel);
      [size, until] = [PAGE, undefined];
      redraw();
      end();
    },
  };
}
