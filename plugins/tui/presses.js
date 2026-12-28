/** Where the mouse can press on the messages of the conversation. */
import { OFFER_ACTS } from "./message.js";

/**
 * @param {object} on what is on the screen: the `thread` as it was drawn, the row `under` which it starts, the `room` it has, the columns from `left`, the row of it that is at the `top`, how many rows are `shown` and `pinned`, and the `reply` on its way with its rows in `extra`
 * @returns the `texts` of the messages by their rows of the screen, the `messages` that are whole on it, and what a click does in `presses`
 */
export function pressesOf({ thread, under, room, left, width, top, reply, extra, shown, pinned, navigation, redraw }) {
  const { center } = navigation;
  const above = under + room - shown;
  const covered = above + pinned;
  const rowOf = (row) => above - top + (row > thread.split ? extra.length : 0);
  const texts = thread.written.map((one) => ({ ...one, start: one.start + rowOf(one.start), end: one.end + rowOf(one.start) }));
  const messages = texts.filter((one) => one.start >= covered && one.end <= room + under);
  const across = { from: left, to: left + width };
  const choose = (id) => () => { navigation.close(); center.choose(id); };
  const profile = (name) => () => { navigation.close(); center.openProfile(name); redraw(); };
  /** The name of who wrote, on its row of the screen, opens their profile. */
  const naming = (name, called, at, y) => at >= 0 && y >= covered && y < room + under ? [{ top: y, bottom: y + 1, from: left + at, to: left + at + Bun.stringWidth(called), run: profile(name) }] : [];
  const presses = texts.filter((one) => one.end > covered && one.start < room + under).flatMap(({ id, author, called, named, start, end: last, edited, quote, thread: answers, offer }) => [
    ...(quote?.channel && start > covered ? [{ top: start - 1, bottom: start, ...across, run: () => navigation.find(quote) }] : []),
    { top: Math.max(start, covered), bottom: Math.min(last, room + under), ...across, run: choose(id) },
    ...[(offer?.channel || offer?.settings || offer?.file) && (() => center.run(id, "o")), answers && (() => center.run(id, "t")), edited && (() => center.run(id, "h"))].map((run, i) => ({ run, i })).filter(({ run }) => run).map(({ run }, i) => { const bottom = last - i - (offer?.isOpen ? offer.rows : 0); return { top: bottom - 1, bottom, ...across, run }; }).filter(({ bottom }) => bottom > covered && bottom <= room + under),
    ...(offer?.isOpen && last > covered && last <= room + under ? [["Add", "a"], ["Dismiss", "d"]].map(([word, key]) => {
      const from = left + offer.at + OFFER_ACTS.indexOf(word);
      return { top: last - 1, bottom: last, from, to: from + word.length, run: () => center.run(id, key) };
    }) : []),
    ...naming(author, called, named, start - (quote ? 1 : 0)),
  ]);
  for (const { id, start, end: last } of thread.codes) { // after the ones of the messages, so they win
    const by = rowOf(start);
    if (last + by > covered && start + by < room + under) presses.push({ top: Math.max(start + by, covered), bottom: Math.min(last + by, room + under), ...across, run: choose(id) });
  }
  if (reply) presses.push(...naming(reply.author, reply.called, Bun.stripANSI(extra[1]?.text ?? "").indexOf(reply.called), above + thread.split + 1 - top));
  return { messages, texts, presses };
}
