/** The last conversations, for the screen where none is open. The browser loads this file too. */
import { dayName, when } from "./thread.js";
import { viewOf } from "./view.js";

const GROUPS = { "#": "Channels", "@": "Team" }; // by how the names start
const MOST = 3; // in each group

/**
 * The groups are always the same ones, so one without rows still has its place.
 * @param {any} app
 * @param {(channel: any) => { author?: string, text?: string }} peek what createPeeks() gives
 * @returns {{ title: string, rows: { id: number, name: string, text: string, when: string }[] }[]}
 */
export function recentOf(app, peek) {
  const talks = app.places().filter(({ name, count, task }) => count && !task && !viewOf(app.views(), name)).sort((a, b) => b.last - a.last);
  return Object.entries(GROUPS).map(([mark, title]) => ({ title, rows: talks.filter(({ name }) => name.startsWith(mark)).slice(0, MOST).map((talk) => {
    const { author, text = "" } = peek(talk);
    const words = text.replace(/\[image \w+\.\w+\]/g, "[image]").replace(/\s+/g, " ");
    return { id: talk.id, name: talk.name, text: author && `@${author}` !== talk.name ? `${author}: ${words}` : words, when: dayName(talk.last) === "Today" ? when(talk.last) : dayName(talk.last) };
  }) }));
}
