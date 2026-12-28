/** The rows of a conversation, and where there is something to do in them. */
import { offerOf, pagesOf, pagesPath } from "guri/ui";
import { linkRows, markLinks } from "./center.js";
import { textOf } from "./hits.js";
import { paint } from "./markdown.js";
import { OFFER_ACTS, messageRows, openedRows, opening } from "./message.js";
import { safe } from "./text.js";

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
  for (const item of items) {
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
      const { text, links } = pagesPath(app) && !message.content.sticker ? markLinks(message.content.text ?? "") : {};
      const marked = links?.size ? { ...message, content: { ...message.content, text } } : message;
      const linked = (own) => links?.size ? linkRows(own, links, { pages: pagesOf(app), run: (link) => follow(link.slice("link ".length)) }) : own;
      if (item.asks) asked.push({ start, rows: linked(messageRows({ ...marked, thread: undefined, content: { ...marked.content, quote: undefined, offer: undefined } }, width).slice(1)) }); // always with the name
      const chosenCode = chosenId?.startsWith(`code ${id} `) ? Number(chosenId.split(" ")[2]) : undefined;
      const own = messageRows(marked, width, again && !isChosen, isChosen, (address) => { addresses.add(address); return titleOf(address); }, chosenCode);
      codes.push(...(own.codes ?? []).map((code, i) => ({ id: `code ${id} ${i}`, start: rows.length + code.start, end: rows.length + code.end })));
      rows.push(...opening(linked(own), addresses, titleOf));
      if (addresses.size) shown.push({ addresses, start, end: rows.length });
      if (message.content.text) written.push({ id: `message ${id}`, author: message.author, named: Bun.stripANSI(textOf(rows[start])).indexOf(`@${message.author}`), quote, start: start + (quote ? 1 : 0), end: rows.length, thread: message.thread?.id, edited: Boolean(message.edited), offer: offer && { ...offer, rows: own.offered, at: Bun.stringWidth(Bun.stripANSI(textOf(rows.at(-1))).split(OFFER_ACTS).slice(0, -1).join(OFFER_ACTS)) }, text: safe(message.content.text) });
    }
  }
  return { rows, asked, opened, written, codes, shown, split };
}
