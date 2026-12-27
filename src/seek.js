/** The small field of the place: a channel or a private conversation is found while its name is written, or it is created. The browser loads this file too. */
import { PARTS } from "./jobs.js";
import { bare, whole } from "./places.js";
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
  const here = () => state.channel ?? state.to;
  /** A page is only read, so nobody writes to it from outside. */
  const placesFor = (stays) => stays ? known().filter(({ name }) => viewOf(app.views(), name)?.kind !== "pages") : known();

  const partOf = ({ id, task }) => task?.state ?? (app.work(id) ? "working" : undefined);
  /** A page says in which one it is, because two can have the same title. */
  function itemOf(place) {
    const title = titleOf(app.views(), place.name);
    const above = place.name.split("/").slice(0, -1).join("/");
    return { id: place.id, title, icon: title === place.name ? undefined : viewOf(app.views(), place.name).icon, help: PARTS[partOf(place)] ?? (above && title !== place.name ? titleOf(app.views(), above) : "") };
  }
  /** What needs the person goes first, and then what works now, but not the one that is open already. */
  const urgency = (place) => place.id === here() ? 2 : { needs: 0, working: 1 }[partOf(place)] ?? 2;

  /** All of them until something is written, then the ones that have it, and at the end the one that would be created. */
  function items() {
    const { text, start, list } = seeking;
    if (list) return list(text);
    const places = placesFor(seeking.stays);
    const name = whole(nameOf(text));
    if (!name) return places.toSorted((a, b) => urgency(a) - urgency(b)).map(itemOf);
    if (text === start && !/[@#/]$/.test(name)) return places.map(itemOf);

    const word = bare(name);
    const full = /^[@#]/.test(name) ? name : `#${name}`;
    const rank = (title) => title === full || title === `@${name}` ? 0 : bare(title).startsWith(word) || bare(title).slice(1).startsWith(word) ? 1 : 2;
    const found = places.filter((one) => bare(one.name).includes(word)).sort((a, b) => rank(a.name) - rank(b.name));
    const isNew = !known().some((one) => !rank(one.name)) && !/^(#|@[^/]*|.*\/)$/.test(full); // nobody is created by writing @name
    return [...found.map(itemOf), ...(isNew ? [{ place: full, title: `Create ${full}`, help: "" }] : [])];
  }

  const api = {
    asked: () => seeking,
    /** The same field for another `list`, which gives its items for what is written: each one with what to `run`, or a `header`. `isKeys` says that the title of each one is a key. */
    openList(list, { hint, heading, isKeys = false }) {
      seeking = { place: true, start: "", text: "", hint, chosen: firstOf(list("")), list, heading, isKeys };
      state.notice = "";
    },
    /**
     * @param {string} [start] what is already written, like #trips/. A page writes nothing, because it is read by its title
     * @param {{ stays?: boolean, missing?: boolean }} [how] whether it only says who the next message goes to, and whether one was sent without saying it
     */
    open(start = app.titleOf(here()) === app.placeName(here()) ? app.placeName(here()) : "", { stays, missing } = {}) {
      const chosen = placesFor(stays).findIndex(({ id }) => id === here());
      seeking = { place: true, start, text: start, stays, missing, ...(missing ? { heading: "A channel is missing", hint: "#" } : { hint: "channel or @agent" }), chosen: !start || /[@#/]$/.test(start) ? 0 : chosen };
      state.notice = "";
    },
    leave() { seeking = undefined; },
    type(text) {
      if (text !== seeking.text) Object.assign(seeking, { text, chosen: seeking.list ? firstOf(seeking.list(text)) : nameOf(text) ? 0 : -1 });
    },
    move(step) {
      const all = items();
      if (all.every(({ header }) => header)) return;
      seeking.chosen = seeking.chosen < 0 ? (step > 0 ? 0 : all.length - 1) : (seeking.chosen + step + all.length) % all.length;
      if (all[seeking.chosen].header) api.move(step);
    },
    near: (index) => { seeking.chosen = index; },
    drawer: () => ({ items: items(), chosen: seeking.chosen }),
    /** Goes to the one that is chosen. With an error the field stays as it is. */
    async finish(index = seeking.chosen) {
      const mine = seeking;
      const { id, run, header, place = mine.stays && typeof id === "string" ? id : undefined } = items()[index] ?? {};
      if (header) return;
      if (run) {
        seeking = undefined;
        run();
        return redraw();
      }
      if (mine.sent || (id === undefined && !place)) return;
      state.notice = "";
      if (place) {
        mine.sent = true;
        try {
          await app.visit(place, mine.stays);
        } catch (error) {
          state.notice = error.message;
          return;
        } finally {
          mine.sent = false;
          redraw();
        }
      } else if (mine.stays) state.to = id;
      else go(id);
      if (seeking === mine) seeking = undefined;
      redraw();
    },
  };
  return api;
}
