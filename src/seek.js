/** The small field of the place: a channel or a private conversation is found while its name is written, or it is created. The browser loads this file too. */
import { PARTS } from "./jobs.js";
import { isWithin } from "./inside.js";
import { bare, byLevel, whole } from "./places.js";
import { titleOf, viewOf } from "./view.js";

const firstOf = (items) => Math.max(0, items.findIndex(({ header }) => !header));

/** What was written, without quotes: here a name has its spaces as they are. */
const nameOf = (text) => text.replace(/['"]/g, "").trim();

/**
 * @param {object} options
 * @param {any} options.app what createApp() gives
 * @param {(channel: number) => void} options.go
 * @param {(message: { id: number, channel: number }) => void} [options.find]
 * @param {() => void} options.redraw
 * @param {() => any[]} [options.known] the places that there are
 */
export function createSeeker({ app, go, find, redraw, known = app.places }) {
  const { state } = app;
  let seeking; // the field that is open
  const here = () => state.channel ?? state.to;
  /** A page is only read, so nobody writes to it from outside. */
  const placesFor = (stays) => stays ? known().filter(({ name }) => viewOf(app.views(), name)?.kind !== "pages") : known();

  const partOf = ({ id, progress }) => progress?.state ?? (app.work(id) ? "working" : undefined);
  /** A page says in which one it is, because two can have the same title. */
  function itemOf(place) {
    const title = titleOf(app.views(), place.name);
    const above = place.name.split("/").slice(0, -1).join("/");
    return { id: place.id, title, icon: title === place.name ? undefined : viewOf(app.views(), place.name).icon, help: PARTS[partOf(place)] ?? (above && title !== place.name ? titleOf(app.views(), above) : "") };
  }
  /** What needs the person goes first, and then what works now, but not the one that is open already. */
  const urgency = (place) => place.id === here() ? 2 : { needs: 0, working: 1 }[partOf(place)] ?? 2;

  /** What is written is looked for everywhere, but not when it starts as a name, or when it only says who the next message goes to. */
  const wordsOf = ({ list, stays, text }) => list || stays || /^[@#]/.test(text) ? "" : text.trim();
  const kindOf = ({ name, progress }) => progress ? "Chats" : /^@[^/]+$/.test(name) ? app.agents().find((one) => one.name === name.slice(1))?.model ? "Agents" : "People" : "Channels";
  const group = (title, id, all) => [{ id, title, help: "", header: true }, ...all];

  /** One that the gateway found: a message, or a channel with something of a plugin. */
  const foundItem = ({ channel, message, title, where, text }) => ({
    id: `found ${message ?? `in ${channel}`}`, title, icon: message ? "message" : viewOf(app.views(), app.placeName(channel))?.icon ?? "hash",
    help: [message && app.titleOf(channel), where, text].filter(Boolean).join(" · "), run: () => message ? find({ id: message, channel }) : go(channel),
  });

  /** Asks the gateway while something is written, one question at a time. What is on the screen stays until the next answer. */
  async function ask(mine) {
    while (seeking === mine && mine.asked !== wordsOf(mine)) {
      const q = mine.asked = wordsOf(mine);
      const found = await (q ? app.call("GET /search", { q }).catch(({ message }) => { state.notice = message; }) : undefined);
      const before = seeking === mine ? items() : [];
      const { id, title } = before[mine.chosen] ?? {};
      const isFirst = mine.chosen === firstOf(before);
      mine.found = found ?? [];
      if (seeking !== mine || !q) continue;
      const again = isFirst ? -1 : items().findIndex((one) => one.id === id && one.title === title);
      mine.chosen = again < 0 ? firstOf(items()) : again;
      redraw();
    }
    mine.asking = undefined;
  }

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
    const found = places.filter((one) => bare(one.name).includes(word)).sort((a, b) => rank(a.name) - rank(b.name) || byLevel(a.name, b.name));
    const isNew = !known().some((one) => !rank(one.name)) && !/^(#|@[^/]*|.*\/)$/.test(full); // nobody is created by writing @name
    const created = isNew ? [{ place: full, title: `Create ${full}`, help: "" }] : [];
    if (!wordsOf(seeking)) return [...found.map(itemOf), ...created];
    const kinds = Map.groupBy(found.filter((one) => viewOf(app.views(), one.name)?.kind !== "pages"), kindOf); // the plugin of the pages finds them, with what they say
    return [...[...kinds].flatMap(([title, all]) => group(title, title, all.map(itemOf))), ...(seeking.found ?? []).flatMap(({ title, items: all }, i) => group(title, `found ${title} ${i}`, all.map(foundItem))), ...created];
  }

  const begin = (opened) => {
    seeking = { place: true, asked: "", ...opened };
    state.notice = "";
  };

  /** @param {(text: string) => any[]} list */
  const openList = (list, { hint, heading, isKeys = false }) => begin({ start: "", text: "", hint, chosen: firstOf(list("")), list, heading, isKeys });

  return {
    asked: () => seeking,
    /** The same field for another `list`, which gives its items for what is written: each one with what to `run`, or a `header`. `isKeys` says that the title of each one is a key. */
    openList,
    /** Looks for what a channel has inside by its name, in all its levels and also in what is archived. */
    openInside(id) {
      const above = app.placeName(id);
      const inside = known().filter(({ name }) => name !== above && isWithin(name, above) && viewOf(app.views(), name)?.kind !== "pages").map((place) => ({ ...itemOf(place), title: place.name.slice(above.length + 1), run: () => go(place.id) }));
      openList((text) => inside.filter(({ title }) => bare(title).includes(bare(whole(nameOf(text))))), { heading: `Search in ${above}`, hint: "the name of a subchannel" });
    },
    /**
     * @param {string} [start] what is already written, like #trips/. A page writes nothing, because it is read by its title
     * @param {{ stays?: boolean, missing?: boolean }} [how] whether it only says who the next message goes to, and whether one was sent without saying it
     */
    open(start = app.titleOf(here()) === app.placeName(here()) ? app.placeName(here()) : "", { stays, missing } = {}) {
      const chosen = !start || /[@#/]$/.test(start) ? 0 : placesFor(stays).findIndex(({ id }) => id === here());
      begin({ start, text: start, stays, missing, ...(missing ? { heading: "A channel is missing", hint: "#" } : { hint: "channel or @agent" }), chosen });
    },
    leave() { seeking = undefined; },
    /** What is written now, and a `step` up or down in what fits. */
    type(text, step) {
      if (!seeking) return;
      if (text !== seeking.text) {
        seeking.text = text;
        seeking.chosen = seeking.list || nameOf(text) ? firstOf(items()) : -1;
        if (seeking.asked !== wordsOf(seeking)) seeking.asking ??= ask(seeking);
      }
      const all = step ? items() : [];
      if (!all.every(({ header }) => header)) do seeking.chosen = (Math.max(seeking.chosen, step > 0 ? -1 : 0) + step + all.length) % all.length; while (all[seeking.chosen].header);
    },
    near(index) { if (seeking && !items()[index]?.header) seeking.chosen = index; },
    drawer: () => seeking && { items: items(), chosen: seeking.chosen },
    /** Goes to the one that is chosen. With an error the field stays as it is. */
    async finish(index = seeking?.chosen) {
      const mine = seeking;
      const seen = (mine && items()[index]) ?? {};
      if (mine?.asking && index === mine.chosen && (seen.run || seen.place || index < 0)) { // the answer can put another one there, which nobody saw yet
        await mine.asking;
        if (seeking !== mine) return;
        index = mine.chosen;
        const now = items()[index];
        if (!seen.run || now?.id !== seen.id || now.title !== seen.title) return redraw();
      }
      const { id, run, header, place = mine?.stays && typeof id === "string" ? id : undefined } = (mine && items()[index]) ?? {};
      if (header || mine?.sent || (!run && id === undefined && !place)) return;
      if (run) {
        seeking = undefined;
        run();
        return redraw();
      }
      state.notice = "";
      try {
        mine.sent = true;
        if (place) await app.visit(place, { stays: mine.stays });
        else if (mine.stays) state.to = id;
        else go(id);
        if (seeking === mine) seeking = undefined;
      } catch ({ message }) { state.notice = message; }
      mine.sent = false;
      redraw();
    },
  };
}
