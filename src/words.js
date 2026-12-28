/** What completes the word that is being typed, the same way in every screen. The browser loads this file too. */
import { bare, byLevel, sameIn, startOfPlace, writePlace } from "./places.js";
import { withPeople } from "./sidebar.js";
import { fullnameOf, userName } from "./who.js";

/**
 * What fits it: a /command, a #channel at the start, an @name anywhere or a :sticker: alone. `choosing` until a command has its name finished, and then it only
 * reminds its parameters. `typed` is what a chosen one takes the place of, and `whole` the one that is already complete.
 * @param {any} app
 * @param {{ text: () => string, before: () => string }} field
 * @param {{ hides?: string[] }} [options] `hides` has the commands that this UI does not have
 * @returns {{ items: { word: string, title: string, help: string, space: boolean, sticker?: string, picture?: string }[], choosing: boolean, typed?: string, whole?: string }}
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
  const word = bare(place?.name ?? typed);
  const isCalled = (name) => word.startsWith("@") && bare(` ${fullnameOf(app, name.slice(1))}`).includes(` ${word.slice(1)}`);
  const places = withPeople(app);
  const same = place && (sameIn(places.map(({ name }) => name), place.name) ?? place.name);
  const called = (name) => name.startsWith("@") ? userName(name) : name;
  const items = places
    .filter(({ name }) => (bare(name).startsWith(word) || isCalled(name)) && (place || !name.includes("/")))
    .sort(({ name: a }, { name: b }) => Number(b === same) - Number(a === same) || byLevel(a, b)) // so a whole name goes there, and not to one with other accents
    .map(({ name, picture }) => ({ word: writePlace(called(name)), title: called(name), picture, help: name.startsWith("@") ? fullnameOf(app, name.slice(1)) : "", space: !place }));
  return { items, typed, whole: place?.open ? typed : called(place ? writePlace(same) : typed), choosing: items.length > 0 };
}

const FITS = 5; // the pages that are shown at once

/** The link to a page that is being typed, with the cursor `at` that place of the text, and what `optionsFor` its words, which are undefined where there is no link. What it returns is like that of wordsFor(). */
export function linksFor(optionsFor, text, at) {
  const [typed, words] = /^[^[\]\n]*\]\]/.test(text.slice(at)) ? [] : text.slice(0, at).match(/\[\[([^[\]\n]*)$/) ?? [];
  const found = optionsFor(words);
  const items = typed === undefined ? [] : found.slice(0, FITS).map(({ title, text: help, insert, post }) => ({ word: `[[${insert}]]`, title, help, space: false, post }));
  return { items, typed, choosing: items.length > 0 };
}
