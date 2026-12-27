import { askedIn } from "./turns.js";

/** What goes before what its bot reads with that filter, or it would think that nobody wrote. */
export const ALONE = "[Only what this routine asked and answered before: what others wrote is left out]\n";

/**
 * What a plugin wrote in the name of a person, like a routine, can use their accounts while they do not look. In a channel where others write,
 * its turn gets only what the same thing asked there before, and what the bot answered to that. Another channel it can read, if it names it.
 * @param {import("./guri.js").Guri} guri
 * @param {{ bot: string, channel: number }} place
 * @param {import("./guri.js").Seen[]} rows the turn
 * @returns {((row: import("./guri.js").Message) => boolean) | undefined} whether it can get a message, or nothing when it can get all of them
 */
export function heardAlone(guri, { bot, channel }, rows) {
  const { person, author, content: { asked } } = askedIn(rows);
  if (!person || asked === undefined || guri.chats.placesOf(channel).every((path) => guri.pair(path))) return undefined;
  const times = new Set(guri.find("m.channel = ? AND m.author = ? AND m.content ->> '$.asked' = ?", channel, author, asked).map(({ id }) => id));
  return (row) => (times.has(row.id) || (row.author === bot && times.has(row.read))) && (row.edited?.author ?? author) === author; // a bot changes its answers for anybody who asks
}
