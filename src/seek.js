/** The small field of the place: a channel or a private conversation is found while its name is written, or it is created. The browser loads this file too. */

/** What was written, without quotes: here a name has its spaces as they are. */
const nameOf = (text) => text.replace(/['"]/g, "").trim();

/**
 * @param {object} options
 * @param {any} options.app what createApp() gives
 * @param {(channel: number) => void} options.go
 * @param {() => void} options.redraw
 * @param {() => any[]} [options.known] the places that there are
 */
export function createSeeker({ app, go, redraw, known = app.places }) {
  const { state } = app;
  let seeking; // the field that is open

  /** All of them until something is written, then the ones that have it, and at the end the one that would be created. */
  function items() {
    const { text, start } = seeking;
    const places = known();
    const name = nameOf(text);
    if (!name || (text === start && !/[@#/]$/.test(name))) return places.map(({ id, name: title }) => ({ id, title, help: "" }));

    const word = name.toLowerCase();
    const full = /^[@#]/.test(name) ? name : `#${name}`;
    const rank = (title) => title === full || title === `@${name}` ? 0 : title.startsWith(word) || title.slice(1).startsWith(word) ? 1 : 2;
    const found = places.filter((one) => one.name.includes(word)).sort((a, b) => rank(a.name) - rank(b.name));
    const isNew = !found.some((one) => !rank(one.name)) && !/^(#|@[^/]*|.*\/)$/.test(full); // nobody is created by writing @name
    return [...found.map(({ id, name: title }) => ({ id, title, help: "" })), ...(isNew ? [{ place: full, title: `Create ${full}`, help: "" }] : [])];
  }

  const api = {
    asked: () => seeking,
    /** @param {string} [start] what is already written, like #trips/ */
    open(start = app.placeName(state.channel) || "") {
      const chosen = known().findIndex(({ id }) => id === state.channel);
      seeking = { place: true, start, text: start, hint: "channel or @agent", chosen: /[@#/]$/.test(start) ? 0 : chosen };
      state.notice = "";
    },
    leave() { seeking = undefined; },
    type(text) {
      if (text !== seeking.text) Object.assign(seeking, { text, chosen: nameOf(text) ? 0 : -1 });
    },
    move(step) {
      const { length } = items();
      if (length) seeking.chosen = seeking.chosen < 0 ? (step > 0 ? 0 : length - 1) : (seeking.chosen + step + length) % length;
    },
    drawer: () => ({ items: items(), chosen: seeking.chosen }),
    /** Goes to the one that is chosen. With an error the field stays as it is. */
    async finish(index = seeking.chosen) {
      const mine = seeking;
      const { id, place } = items()[index] ?? {};
      if (mine.sent || (id === undefined && !place)) return;
      state.notice = "";
      if (place) {
        mine.sent = true;
        try {
          await app.visit(place);
        } catch (error) {
          state.notice = error.message;
          return;
        } finally {
          mine.sent = false;
          redraw();
        }
      } else go(id);
      if (seeking === mine) seeking = undefined;
      redraw();
    },
  };
  return api;
}
