/** The rows of a conversation, and where there is something to do in them. */
import { createDrawn, cutOf, offerOf, pagesOf, pagesPath, threadOf } from "guri/ui";
import { linkRows, markLinks } from "./center.js";
import { textOf } from "./hits.js";
import { paint } from "./markdown.js";
import { OFFER_ACTS, messageRows, nameIn, openedRows, opening, plainRows } from "./message.js";
import { safe } from "./text.js";

const PINNED = 4; // rows that the last question can have over the conversation

/**
 * Sets how far from the end the conversation is scrolled: what is being read stays still, also when something above or below it changes, and what was
 * chosen is seen.
 * @returns {(one: { start: number }) => number} how many rows are from where one starts to the end, without the `under` rows of the reply on its way
 */
export function holdScroll(thread, { state, all, under, room, chosenId, following }) {
  const fromEnd = ({ start }) => all.length - start - (start > thread.split ? under : 0);
  const read = thread.written.find(({ id }) => id === thread.read?.id);
  if ((state.scroll || thread.wasCut) && thread.total !== undefined) state.scroll += read ? fromEnd(read) - thread.read.fromEnd : all.length - thread.total;
  thread.total = all.length;
  thread.wasCut = thread.isCut;
  const followed = following !== thread.followed && [...thread.written, ...thread.codes].find(({ id }) => id === chosenId);
  if (followed) { // so all of it is seen, under what the top can have over it
    const by = all.length - (followed.start > thread.split ? under : 0);
    state.scroll = Math.max(Math.min(state.scroll, by - followed.end), by - room - followed.start + 1 + PINNED);
  }
  thread.followed = following;
  state.scroll = Math.max(0, Math.min(state.scroll, all.length - room));
  return fromEnd;
}

/** Which part of the conversation on the screen has its rows made: some of its messages, so a long one costs what a short one does. */
export function createDrawnThread({ app, navigation, redraw }) {
  let isReset = false; // it went to the end, so there is nothing to hold
  const drawn = createDrawn({ app, redraw, center: navigation.center, beside: () => navigation.center.beside(), end: () => { app.state.scroll = 0; isReset = true; redraw(); } });
  let channel;
  return {
    more: drawn.more,
    toEnd: drawn.toEnd,
    /** @returns {{ items: any[], above: boolean, isCut: boolean, isReset: boolean }} what cutOf() gives. With `isReset` it is the end, whatever was read before */
    of(busy) {
      if (channel !== app.state.channel) drawn.of(channel = app.state.channel);
      const messages = app.messages(channel);
      if (drawn.bring(messages)) [app.state.scroll, isReset] = [0, true];
      const cut = { ...cutOf(navigation.opened(threadOf(messages, busy)), drawn.how()), isReset };
      isReset = false;
      return cut;
    },
  };
}

/**
 * @param {any[]} items what withOpened() gives
 * @param {number} width
 * @param {{ app: any, picked?: number, chosenId?: string, titleOf: (address: string) => string | undefined, follow: (link: string) => void, press: (one: any) => void, turns: (id: string) => void }} on
 */
export function threadRows(items, width, { app, picked, chosenId, titleOf, follow, press, turns }) {
  const rows = [];
  const asked = []; // where the ones that stay at the top are
  const opened = []; // where the channels that were opened are
  const written = []; // where the ones with a text are
  const codes = []; // and their codes
  const shown = []; // where the ones with a preview are
  let split = 0; // where the reply on its way goes
  function add(item) {
    const { type, message, again } = item;
    if (type === "reply") split = rows.length;
    else if (type === "cleared") rows.push("", paint(90, "~".repeat(width)));
    else if (type === "opened") {
      const { rows: own, stops } = openedRows(item, width, { picked, press, turns });
      opened.push(...stops.map((one) => ({ ...one, start: rows.length + one.start, end: rows.length + one.end })));
      rows.push(...own);
    } else {
      const { id, content: { quote } } = message;
      const start = rows.length + 1;
      const offer = offerOf(message);
      const isChosen = `message ${id}` === chosenId;
      const addresses = new Set(); // of its previews, which are asked for when it is near the screen
      const { text, links } = pagesPath(app) && !message.content.sticker ? markLinks(message.drawn ?? "") : {};
      const marked = links?.size ? { ...message, drawn: text } : message;
      const linked = (own) => links?.size ? linkRows(own, links, { pages: pagesOf(app), run: (link) => follow(link.slice("link ".length)) }) : own;
      if (item.asks) asked.push({ start, rows: linked(messageRows({ ...marked, thread: undefined, content: { ...marked.content, quote: undefined, offer: undefined } }, width).slice(1)) }); // always with the name
      const chosenCode = chosenId?.startsWith(`code ${id} `) ? Number(chosenId.split(" ")[2]) : undefined;
      const own = messageRows(marked, width, again && !isChosen, isChosen, (address) => { addresses.add(address); return titleOf(address); }, chosenCode);
      codes.push(...(own.codes ?? []).map((code, i) => ({ id: `code ${id} ${i}`, start: rows.length + code.start, end: rows.length + code.end })));
      rows.push(...opening(linked(own), addresses, titleOf));
      if (addresses.size) shown.push({ addresses, start, end: rows.length });
      const called = nameIn(message.called, width);
      if (message.content.text) written.push({ id: `message ${id}`, author: message.author, called, named: Bun.stripANSI(textOf(rows[start])).indexOf(called), quote, start: start + (quote ? 1 : 0), end: rows.length, thread: message.thread?.id, edited: Boolean(message.edited), offer: offer && { ...offer, rows: own.offered, at: Bun.stringWidth(Bun.stripANSI(textOf(rows.at(-1))).split(OFFER_ACTS).slice(0, -1).join(OFFER_ACTS)) }, text: safe(message.content.text) });
    }
  }
  for (const item of items) {
    const { length } = rows;
    app.part("a message", () => add(item), () => {
      rows.length = length;
      if (item.message) rows.push(...plainRows(item.message, width));
    });
  }
  return { rows, asked, opened, written, codes, shown, split };
}
