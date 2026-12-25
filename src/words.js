/** What completes the word that is being typed, the same way in every screen. The browser loads this file too. */
import { startOfPlace, writePlace } from "./places.js";

/**
 * What fits it: a /command, a #channel at the start or an @name anywhere. `choosing` until a command has its name finished, and then it only
 * reminds its parameters. `typed` is what a chosen one takes the place of, and `whole` the one that is already complete.
 * @param {any} app
 * @param {{ text: () => string, before: () => string }} field
 * @param {{ hides?: string[] }} [options] `hides` has the commands that this UI does not have
 * @returns {{ items: { word: string, title: string, help: string, space: boolean }[], choosing: boolean, typed?: string, whole?: string }}
 */
export function wordsFor(app, field, { hides = [] } = {}) {
  const [, command, rest] = field.text().match(/^\/([^\s/]*)(\s.*)?$/) ?? [];
  if (command !== undefined) {
    const known = app.commands().filter((one) => !hides.includes(one.name));
    const found = known.filter(({ name, params }) => rest === undefined ? name.startsWith(command) : name === command && params.length);
    const items = found.map(({ name, params, help }) => ({ word: `/${name}`, title: `/${[name, ...params].join(" ")}`, help, space: params.length > 0 }));
    return { items, typed: `/${command}`, whole: `/${command}`, choosing: rest === undefined && items.length > 0 };
  }

  const before = field.before();
  const place = startOfPlace(before);
  const typed = place ? before : before.match(/(?<!\S)@[^\s@#]*$/)?.[0]; // or a mention in a message
  if (!typed) return { items: [], choosing: false };
  const items = app.places().map(({ name }) => name)
    .filter((name) => name.startsWith(place?.name ?? typed) && (place || !name.includes("/")))
    .sort((a, b) => Number(b === place?.name) - Number(a === place?.name)) // so a whole name goes there, and not to what is inside
    .map((name) => ({ word: writePlace(name), title: name, help: "", space: !place }));
  return { items, typed, whole: place && !place.open ? writePlace(place.name) : typed, choosing: items.length > 0 };
}
