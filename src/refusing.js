/**
 * The no of the owner to a plugin that an agent made. Its proposal is a line in the conversation where it was asked for, with the name of the
 * plugin in `draft`, so the message says who made it and where: that agent has the no in what it reads there, until it makes the plugin again.
 */
import { rmSync } from "node:fs";

const proposals = (guri) => guri.find("m.content ->> '$.draft' IS NOT NULL").filter(({ content }) => content.draft); // an encrypted one says its name only once it is open
const saidOf = (guri, name) => proposals(guri).filter(({ content }) => content.draft === name);

function mark(guri, messages, fields) {
  for (const message of messages) {
    guri.alter(message.id, fields);
    guri.onChange(message);
  }
}

/** Says it once while it waits, however many times the agent changes it. In a chat between agents nobody would read it, so it goes where the owner asked. */
export function propose(guri, { name, title }, { channel, bot }) {
  const place = guri.chats.placesOf(channel).find((one) => guri.isIn(guri.owner(), one));
  if (!place || saidOf(guri, name).some(({ path, content }) => path === place && !content.refused)) return;
  guri.dispatch({ channel: guri.channelId(place), author: bot, content: { text: `made the plugin ${title}`, draft: name, system: true, quiet: true, sent: true } });
}

/** With the yes there is nothing left to answer, and what was refused before does not count anymore. */
export const accepted = (guri, name) => mark(guri, saidOf(guri, name), { draft: null, refused: null });

export function refuse(guri, name, folder) {
  rmSync(folder, { recursive: true, force: true }); // without the folder there can still be a line that waits
  mark(guri, saidOf(guri, name).filter(({ content }) => !content.refused), { refused: true });
  guri.onSettings();
}

/** The names of the ones whose last proposal was refused, in a channel, where it was asked from or in another chat that was opened from there. */
export function refusedNear(guri, channel) {
  const places = guri.chats.placesOf(channel);
  const near = proposals(guri).filter((one) => guri.chats.placesOf(one.channel).some((path) => places.includes(path)));
  const last = new Map(near.map(({ content }) => [content.draft, content.refused]));
  return [...last].filter(([, refused]) => refused).map(([name]) => name);
}
