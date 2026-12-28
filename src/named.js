/** Who a message is for, by what it says. The browser loads this file too. */

/** The names written with an @. */
export const mentionsOf = (text) => [...text.toLowerCase().matchAll(/(?<![\w.@/-])@([a-z0-9_-]+)/g)].map((match) => match[1]);

/** The user name in what somebody writes for it, in any case and with its @ or not. */
export const nameOf = (written = "") => String(written).trim().toLowerCase().replace(/^@/, "");

/**
 * Whether a bot of a channel has to answer what is written there: the ones that it names do, and without names the one that is quoted. One that gets everything always does.
 * @param {string} bot
 * @param {{ bots: string[], names: string[], quoted: () => string | undefined, all: () => boolean }} what the `bots` of the channel, the `names` of the message, who wrote the one that it quotes, and whether the bot gets also what is not for it
 */
export const isFor = (bot, { bots, names, quoted, all }) => (names.some((name) => bots.includes(name)) ? names.includes(bot) : quoted() === bot) || all();
