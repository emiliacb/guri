/** What completes the word that is being typed, the same way in every screen. The browser loads this file too. */
import { bare, byLevel, startOfPlace, writePlace } from "./places.js";

/**
 * What fits it: a /command, a #channel at the start, an @name anywhere or a :sticker: alone. `choosing` until a command has its name finished, and then it only
 * reminds its parameters. `typed` is what a chosen one takes the place of, and `whole` the one that is already complete.
 * @param {any} app
 * @param {{ text: () => string, before: () => string }} field
 * @param {{ hides?: string[] }} [options] `hides` has the commands that this UI does not have
 * @returns {{ items: { word: string, title: string, help: string, space: boolean, sticker?: string }[], choosing: boolean, typed?: string, whole?: string }}
 */
export function wordsFor(app, field, { hides = [] } = {}) {
  const [, command, rest] = field.text().match(/^\/([^\s/]*)(\s.*)?$/) ?? [];
  if (command !== undefined) {
    const known = app.commands().filter((one) => !hides.includes(one.name));
    const found = known.filter(({ name, params }) => rest === undefined ? name.startsWith(command) : name === command && params.length);
    const items = found.map(({ name, params, help }) => ({ word: `/${name}`, title: `/${[name, ...params].join(" ")}`, help, space: params.length > 0 }));
    return { items, typed: `/${command}`, whole: `/${command}`, choosing: rest === undefined && items.length > 0 };
  }

  const [half] = field.text().match(/^:[^\s:]*$/) ?? [];
  if (half) {
    const items = (app.me().stickers ?? []).map(({ name, sticker }) => ({ word: `:${name}:`, title: `:${name}:`, help: "sticker", space: false, sticker })).filter(({ word }) => word.startsWith(half));
    return { items, typed: half, choosing: items.length > 0 };
  }

  const before = field.before();
  const place = startOfPlace(before);
  const typed = place ? before : before.match(/(?<!\S)@[^\s@#]*$/)?.[0]; // or a mention in a message
  if (!typed) return { items: [], choosing: false };
  const items = app.places().map(({ name }) => name)
    .filter((name) => bare(name).startsWith(bare(place?.name ?? typed)) && (place || !name.includes("/")))
    .sort((a, b) => Number(b === place?.name) - Number(a === place?.name) || byLevel(a, b)) // so a whole name goes there, and not to one with other capitals or accents
    .map((name) => ({ word: writePlace(name), title: name, help: "", space: !place }));
  return { items, typed, whole: place && !place.open ? writePlace(place.name) : typed, choosing: items.length > 0 };
}

const FITS = 5; // the names of pages that are shown at once

/** The [[name]] of a page that is being typed, with the cursor `at` that place of the text. What it returns is like that of wordsFor(). */
export function linksFor(pages, text, at) {
  const [typed, name] = /^[^[\]\n]*\]\]/.test(text.slice(at)) ? [] : text.slice(0, at).match(/\[\[([^[\]\n]*)$/) ?? [];
  const items = typed === undefined ? [] : pages.filter(({ title, link }) => [title, link].some((one) => bare(one).includes(bare(name))))
    .slice(0, FITS).map(({ title, link }) => title.toLowerCase() === link ? title : link)
    .map((title) => ({ word: `[[${title}]]`, title, help: "", space: false }));
  return { items, typed, choosing: items.length > 0 };
}
