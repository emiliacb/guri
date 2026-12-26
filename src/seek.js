/** The small field of the place: a channel or a private conversation is found while its name is written, or it is created. The browser loads this file too. */
import { PARTS } from "./jobs.js";
import { titleOf, viewOf } from "./view.js";

const firstOf = (items) => Math.max(0, items.findIndex(({ header }) => !header));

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

  const partOf = ({ id, task }) => task?.state ?? (app.work(id) ? "working" : undefined);
  /** A page says in which one it is, because two can have the same title. */
  function itemOf(place) {
    const title = titleOf(app.views(), place.name);
    const above = place.name.split("/").slice(0, -1).join("/");
    return { id: place.id, title, icon: title === place.name ? undefined : viewOf(app.views(), place.name).icon, help: PARTS[partOf(place)] ?? (above && title !== place.name ? titleOf(app.views(), above) : "") };
  }
  /** What needs the person goes first, and then what works now, but not the one that is open already. */
  const urgency = (place) => place.id === state.channel ? 2 : { needs: 0, working: 1 }[partOf(place)] ?? 2;

  /** All of them until something is written, then the ones that have it, and at the end the one that would be created. */
  function items() {
    const { text, start, list } = seeking;
    if (list) return list(text);
    const places = known();
    const name = nameOf(text);
    if (!name) return places.toSorted((a, b) => urgency(a) - urgency(b)).map(itemOf);
    if (text === start && !/[@#/]$/.test(name)) return places.map(itemOf);

    const word = name.toLowerCase();
    const full = /^[@#]/.test(name) ? name : `#${name}`;
    const rank = (title) => title === full || title === `@${name}` ? 0 : title.startsWith(word) || title.slice(1).startsWith(word) ? 1 : 2;
    const found = places.filter((one) => one.name.includes(word)).sort((a, b) => rank(a.name) - rank(b.name));
    const isNew = !found.some((one) => !rank(one.name)) && !/^(#|@[^/]*|.*\/)$/.test(full); // nobody is created by writing @name
    return [...found.map(itemOf), ...(isNew ? [{ place: full, title: `Create ${full}`, help: "" }] : [])];
  }

  const start = (opened) => {
    seeking = { place: true, ...opened };
    state.notice = "";
  };

  return {
    asked: () => seeking,
    /** The same field for another `list`, which gives its items for what is written: each one with what to `run`, or a `header`. `isKeys` says that the title of each one is a key. */
    openList: (list, { hint, heading, isKeys = false }) => start({ start: "", text: "", hint, chosen: firstOf(list("")), list, heading, isKeys }),
    /** @param {string} [text] what is already written, like #trips/. A page writes nothing, because it is read by its title */
    open(text = app.titleOf(state.channel) === app.placeName(state.channel) ? app.placeName(state.channel) : "") {
      const here = known().findIndex(({ id }) => id === state.channel);
      start({ start: text, text, hint: "channel or @agent", chosen: !text || /[@#/]$/.test(text) ? 0 : here });
    },
    leave() { seeking = undefined; },
    /** What is written now, and a `step` up or down in what fits. */
    type(text, step) {
      if (!seeking) return;
      if (text !== seeking.text) Object.assign(seeking, { text, chosen: seeking.list ? firstOf(seeking.list(text)) : nameOf(text) ? 0 : -1 });
      const all = step ? items() : [];
      if (!all.every(({ header }) => header)) do seeking.chosen = (Math.max(seeking.chosen, step > 0 ? -1 : 0) + step + all.length) % all.length; while (all[seeking.chosen].header);
    },
    near(index) { if (seeking) seeking.chosen = index; },
    drawer: () => seeking && { items: items(), chosen: seeking.chosen },
    /** Goes to the one that is chosen. With an error the field stays as it is. */
    async finish(index = seeking?.chosen) {
      const mine = seeking;
      const { id, place, run, header } = (mine && items()[index]) ?? {};
      if (header || mine?.sent || (id === undefined && !place)) return;
      if (run) {
        seeking = undefined;
        run();
        return redraw();
      }
      state.notice = "";
      try {
        mine.sent = true;
        if (place) await app.visit(place);
        else go(id);
        if (seeking === mine) seeking = undefined;
      } catch ({ message }) { state.notice = message; }
      mine.sent = false;
      redraw();
    },
  };
}
