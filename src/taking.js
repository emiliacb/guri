/** What a person deletes: a message of theirs goes from the database, from what the bots know, and with the images that only it had. */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { Fatal, opens } from "./db.js";
import { imagesIn } from "./gateway.js";
import { cutIn, cutOut } from "./label.js";
import { without } from "./turns.js";

/**
 * Deletes a message, which only its author does. Its row stays without the text, because without a row the next message could get the same id, and a plugin that wrote it would do it again.
 * @param {import("./guri.js").Guri} guri
 * @param {number} id
 * @param {string} person
 * @param {boolean} [unread] only if no bot has started with it, for who writes it again: its images stay, because the text names them
 * @returns {string} what it said
 */
export function take(guri, id, person, unread) {
  const [message] = guri.find("m.id = ?", id);
  const { at, author, channel, path, content } = message;
  if (author !== person || at < guri.sessions.accessOf(person).since) throw new Fatal("only who wrote a message can delete it", 403);
  if (opens(message)) throw new Fatal("a chat needs what was asked first. Archive it to end it", 409);
  if (content.system || content.child || content.first || content.upto !== undefined) throw new Fatal("that message cannot be deleted", 400);
  const readBy = ([key, { waiting }]) => id <= (guri.reading.get(key) ?? 0) || !waiting.some((row) => row.id === id);
  const bots = [...guri.states].filter(([, state]) => state.channel === channel && guri.asks(state.bot, message));
  if (unread && (!bots.length || bots.some(readBy))) throw new Fatal("it was already read", 409);

  const texts = guri.versions(message).map(({ text }) => text);
  guri.db.transaction(() => {
    guri.blank(message);
    // Who compacts copies what was said into the summary.
    for (const row of guri.find("m.channel = ? AND m.id > ? AND (m.content -> '$.start' IS NOT NULL OR m.content -> '$.after' IS NOT NULL)", channel, id)) if (!row.content.closed) guri.save({ ...row, content: cutIn(row.content, texts) });
  })();
  if (!unread) for (const name of new Set(texts.flatMap(imagesIn))) if (!guri.isNamed(name)) rmSync(join(guri.images, name), { force: true });

  guri.attention.forget();
  for (const [key, state] of guri.states) {
    if (state.channel !== channel) continue;
    const turn = guri.turns.get(key);
    turn?.cuts.push(...texts); // its model can be writing a summary with them
    guri.states.set(key, without(state, id, turn?.work.read ?? 0, (text) => cutOut(text, texts)));
  }
  for (const { work } of guri.turnsIn(channel)) for (const row of work.rows) Object.assign(row, { content: cutIn(row.content, texts) }, row.id === id && { gone: true }); // the turn that runs has its own rows
  guri.chats.deleted(message);
  guri.flush(); // after everything that writes, or a copy stays in the file
  guri.refreshViewOf(path);
  guri.onChange({ id, channel });
  return content.text;
}
