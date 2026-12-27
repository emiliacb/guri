/** The rows of a conversation, and where there is something to do in them. */
import { pagesOf, pagesPath } from "guri/ui";
import { linkRows, markLinks } from "./center.js";
import { textOf } from "./hits.js";
import { paint } from "./markdown.js";
import { chatsRows, messageRows, opening } from "./message.js";
import { safe } from "./text.js";

/**
 * @param {any[]} items what threadOf() gives
 * @param {number} width
 * @param {{ app: any, picked?: number, chosenId?: string, titleOf: (address: string) => string | undefined, follow: (link: string) => void }} on
 */
export function threadRows(items, width, { app, picked, chosenId, titleOf, follow }) {
  const rows = [];
  const asked = []; // where the messages of people are
  const opened = []; // where the ones of the subchannels are
  const written = []; // where the ones with a text are
  const codes = []; // and their codes
  const shown = []; // where the ones with a preview are
  let split = 0; // where the reply on its way goes
  for (const item of items) {
    const { type, message, again } = item;
    if (type === "reply") split = rows.length;
    else if (type === "cleared") rows.push("", paint(90, "~".repeat(width)));
    else if (type === "chats") {
      rows.push(...chatsRows(item, width, app.colorOf, picked));
      item.chats.forEach(({ id, content: { child } }, i, { length }) => opened.push({ id, channel: child.id, start: rows.length - length + i, end: rows.length - length + i + 1 }));
    } else {
      const { id, person, content: { child, quote } } = message;
      const start = rows.length + 1;
      const isChosen = id === picked || `message ${id}` === chosenId;
      const addresses = new Set(); // of its previews, which are asked for when it is near the screen
      const { text, links } = pagesPath(app) && !message.content.sticker ? markLinks(message.content.text ?? "") : {};
      const marked = links?.size ? { ...message, content: { ...message.content, text } } : message;
      const linked = (own) => links?.size ? linkRows(own, links, { pages: pagesOf(app), run: (link) => follow(link.slice("link ".length)) }) : own;
      if (person && !child) asked.push({ start, rows: linked(messageRows({ ...marked, thread: undefined, content: { ...marked.content, quote: undefined } }, width).slice(1)) }); // always with the name
      const chosenCode = chosenId?.startsWith(`code ${id} `) ? Number(chosenId.split(" ")[2]) : undefined;
      const own = messageRows(marked, width, again && !isChosen, isChosen, (address) => { addresses.add(address); return titleOf(address); }, chosenCode);
      if (!child) codes.push(...(own.codes ?? []).map((code, i) => ({ id: `code ${id} ${i}`, start: rows.length + code.start, end: rows.length + code.end })));
      rows.push(...opening(linked(own), addresses, titleOf));
      if (addresses.size) shown.push({ addresses, start, end: rows.length });
      if (child) opened.push({ id, channel: child.id, start, end: rows.length });
      if (message.content.text && !child) written.push({ id: `message ${id}`, author: message.author, named: Bun.stripANSI(textOf(rows[start])).indexOf(`@${message.author}`), quote, start: start + (quote ? 1 : 0), end: rows.length, thread: message.thread?.id, edited: Boolean(message.edited), text: safe(message.content.text) });
    }
  }
  return { rows, asked, opened, written, codes, shown, split };
}
