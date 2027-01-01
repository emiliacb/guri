/** The small field of the place: a channel or a private conversation is found while its name is written, or it is created. The browser loads this file too. */
import { PARTS, partOf } from "./jobs.js";
import { isWithin } from "./inside.js";
import { OPERATORS, VALUES, lastWord, operatorOf, parseQuery, takeOperators, textOf } from "./operators.js";
import { bare, byLevel, fold, isPath, lookedFor, whole } from "./places.js";
import { when } from "./thread.js";
import { pictureIn, titleOf, viewOf } from "./view.js";
import { fullnameOf, shownName, shownPlace, storedAs, userName } from "./who.js";

/** What the place of the next message says while there is none. */
export const NOWHERE = "Choose a place";

/** What the option of the start that says it is called, and its list. */
export const USUAL = "New messages go to";

/** The only row of a list where nothing fits, so its box does not close. */
export const NOBODY = { id: "nothing", title: "Nothing has that name", help: "", header: true };

/** A place as it is found: a private conversation by the user name of who it is with. */
const foundAs = (place) => place.startsWith("@") ? userName(place) : place;

/** The first choice is not one that only writes an operator, unless there is nothing else. */
const firstOf = (items) => {
  const at = items.findIndex(({ header, writes }) => !header && !writes);
  return Math.max(0, at < 0 ? items.findIndex(({ header }) => !header) : at);
};

/** Whether the gateway takes a place as a new one. Nobody is created by writing @name. */
const canBeMade = (place) => !/^@[^/]*$/.test(place) && isPath(place.replace(/^[@#]/, ""));

const MOST = 7; // names over the name, when who is written to is chosen
/** Says which ones are done or archived, or inside of one that is. */
function endedOf(places) {
  const ended = places.filter(({ progress }) => progress?.state === "done" || progress?.state === "archived");
  return (place) => ended.some(({ name }) => isWithin(place.name, name));
}

/**
 * @param {object} options
 * @param {any} options.app what createApp() gives
 * @param {(channel: number) => void} options.go
 * @param {(message: { id: number, channel: number }) => void} [options.find]
 * @param {() => void} options.redraw
 * @param {() => any[]} [options.known] the places that there are
 * @param {() => boolean} [options.listsAll] whether there is room for every name, and not only for a few over the field
 */
export function createSeeker({ app, go, find, redraw, known = app.places, listsAll = () => false }) {
  const { state, goesTo: here } = app;
  let seeking; // the field that is open
  /** A page is only read, so nobody writes to it from outside. */
  const placesFor = (stays) => known().filter(({ name }) => {
    const view = viewOf(app.views(), name);
    return stays ? !view || view.kind === "list" && !view.short : !view?.short;
  });

  const stateOf = ({ id, progress }) => (progress && partOf(progress, app.me()?.name)) ?? (app.work(id) ? "working" : undefined);
  const fullnameIn = (place) => place.startsWith("@") ? fullnameOf(app, storedAs(place).slice(1)) : "";
  const saysFullname = (place, word) => !["", "@"].includes(word) && !word.startsWith("#") && bare(fullnameIn(place)).includes(word.replace(/^@/, ""));
  /** A page says in which one it is, because two can have the same title, and somebody their full name. */
  function itemOf(place) {
    const title = titleOf(app.views(), place.name);
    const above = place.name.split("/").slice(0, -1).join("/");
    return { id: place.id, picture: place.picture, title: title === place.name ? foundAs(title) : title, icon: title === place.name ? undefined : viewOf(app.views(), place.name).icon, help: [fullnameIn(place.name), PARTS[stateOf(place)] ?? (above && title !== place.name ? titleOf(app.views(), above) : "")].filter(Boolean).join(" · ") };
  }
  /** What needs the person goes first, and then what works now, but not the one that is open already. */
  const urgency = (place) => place.id === here() ? 2 : { needs: 0, working: 1 }[stateOf(place)] ?? 2;

  /** What is written is looked for everywhere, but not when it starts as a name, or when it only says who the next message goes to. */
  const queryOf = ({ list, stays, over, text, pieces }) => {
    if (list || stays || over) return "";
    const q = [...pieces.map(textOf), text.trim()].join(" ").trim();
    return /^[@#]/.test(q) && !parseQuery(q).pieces.length && !operatorOf(q) ? "" : q;
  };
  /** The view whose word is in `in:`, so only what its plugin finds is there. */
  const keptBy = (pieces) => app.views().find((view) => view.in && pieces.some(({ name, value }) => name === "in" && bare(value).replace(/^#/, "") === view.in));
  const kindOf = ({ name, progress }) => progress ? "Chats" : /^@[^/]+$/.test(name) ? app.agents().find((one) => one.name === name.slice(1))?.model ? "Agents" : "People" : "Channels";
  const group = (title, id, all) => all.length ? [{ id, title, help: "", header: true }, ...all] : [];

  /** One that the gateway found: a message, or a channel with something of a plugin. */
  const foundItem = ({ channel, message, title, where, text, at }, marks) => ({
    id: `found ${message ?? `in ${channel}`}`, title, marks, picture: message ? undefined : pictureIn(app, app.placeName(channel)), icon: message ? "message" : viewOf(app.views(), app.placeName(channel))?.icon ?? "hash",
    help: [message && shownPlace(app, app.placeName(channel)), message ? shownName(app, where, at) : where, at && when(at), text].filter(Boolean).join(" · "), run: () => message ? find({ id: message, channel }) : go(channel),
  });

  /** Asks the gateway while something is written, one question at a time. What is on the screen stays until the next answer. */
  async function ask(mine) {
    while (seeking === mine && mine.asked !== queryOf(mine)) {
      const q = mine.asked = queryOf(mine);
      const found = await (q ? app.call("GET /search", { q, zone: Intl.DateTimeFormat().resolvedOptions().timeZone }).catch(({ message }) => { state.notice = message; }) : undefined);
      const before = seeking === mine ? items() : [];
      const { id, title } = before[mine.chosen] ?? {};
      const isFirst = mine.chosen === firstOf(before);
      mine.found = found ?? [];
      mine.answered = found ? q : undefined; // after an error it is not known whether there is something
      if (seeking !== mine || !q) continue;
      const again = isFirst ? -1 : items().findIndex((one) => one.id === id && one.title === title);
      mine.chosen = again < 0 ? firstOf(items()) : again;
      redraw();
    }
    mine.asking = undefined;
  }

  /** The values that are offered for an operator. */
  const valuesOf = (name) => name === "from" ? app.agents().map((one) => userName(one.name))
    : name === "in" ? [...app.views().flatMap((view) => view.in ?? []), ...placesFor(true).map((place) => foundAs(place.name))] : VALUES[name];
  /** The values of the operator that is being written. */
  function valueItems(text) {
    const { name, value } = operatorOf(lastWord(text)) ?? {};
    if (!name) return [];
    const word = bare(value).replace(/^[@#]/, "");
    const fit = valuesOf(name).filter((one) => bare(one).includes(word) || saysFullname(one, word)).sort((a, b) => bare(b).replace(/^[@#]/, "").startsWith(word) - bare(a).replace(/^[@#]/, "").startsWith(word));
    return fit.map((one) => ({ id: `operator ${name}:${one}`, title: textOf({ name, value: one }), help: fullnameIn(one) || OPERATORS[name], icon: "search", piece: { name, value: one } }));
  }
  /** The operators whose name is being written, or all of them while nothing is. */
  function nameItems(text, but = []) {
    const word = bare(lastWord(text)).replace(/^@/, "");
    if (text.trim() && word.length < 2) return [];
    const all = Object.entries(OPERATORS).filter(([name]) => name.startsWith(word) && !but.includes(name));
    return group("Filters", "filters", all.map(([name, help]) => ({ id: `operator ${name}`, title: `${name}:`, help, icon: "search", writes: `${name}:` })));
  }

  /** What the gateway found, and that there is nothing once it said so. */
  function foundItems() {
    const marks = parseQuery(queryOf(seeking)).words.split(" ").filter(Boolean);
    return (seeking.found ?? []).flatMap(({ title, items: all }, i) => group(title, `found ${title} ${i}`, all.map((one) => foundItem(one, marks))));
  }
  const nothing = () => seeking.answered === queryOf(seeking) && !seeking.found.length ? [{ id: "nothing", title: "No results", help: "", header: true }] : [];

  /** With operators only what fits them is there: no place is listed, and what can be created has the name of the words that are left. */
  function narrowed() {
    const { text, pieces } = seeking;
    const values = valueItems(text);
    const view = keptBy(pieces);
    const names = operatorOf(lastWord(text)) || !pieces.length ? [] : nameItems(text, view ? ["in", "is"] : []); // a view has no other place, and no chats
    const words = lookedFor(parseQuery(text).words);
    const found = foundItems();
    const name = view ? words : words && whole(words);
    const full = !view && name && (/^[@#]/.test(name) ? storedAs(name) : `#${name}`);
    const exists = view ? found.some(({ title, header }) => !header && bare(title) === bare(name)) : known().some((one) => fold(one.name) === fold(full));
    const created = !app.can("member") || !name || values.length || exists || !(view ? view.paths && isPath(name) : canBeMade(full)) ? []
      : view ? [{ id: `create page ${name}`, title: `Create ${name}`, help: "", icon: "plus", run: () => app.call(view.paths.create, { name }).then(({ join }) => go(join)).catch(({ message }) => { state.notice = message; }).finally(redraw) }]
        : [{ place: full, title: `Create ${foundAs(full)}`, help: "" }];
    return [...group("Filters", "filters", values), ...names, ...found, ...(values.length ? [] : nothing()), ...created];
  }

  /** All of them until something is written, then the ones that have it, and at the end the one that would be created. */
  function items() {
    const { text, start, list, over, pieces } = seeking;
    const stays = seeking.stays || over; // only the places
    if (list) return list(text);
    if (pieces.length || !stays && parseQuery(text).operators) return narrowed();
    const places = placesFor(stays);
    const isEnded = endedOf(places);
    const near = app.placeName(here());
    const [first, ...rest] = whole(lookedFor(text)).split("/");
    const user = near.startsWith("@") && near.slice(1).split("/")[0];
    const isInside = over && user && rest.length > 0 && [user, bare(shownName(app, user))].includes(bare(first)); // the field has the name of a chat as it is shown, with no @
    const name = [isInside ? user : first, ...rest].join("/");
    const operators = stays ? [] : nameItems(text);
    /** Over the field, so the best one is the last: the one next to it. */
    const upward = (found, created = []) => found.length + created.length ? [...found.slice(0, listsAll() ? undefined : MOST - created.length).map(itemOf), ...created].reverse() : [NOBODY];
    if (over && (!name || text === start && !seeking.turn && !/[@#/]$/.test(name))) {
      return upward(places.filter((one) => !isEnded(one)).toSorted((a, b) => (b.id === here()) - (a.id === here()) || urgency(a) - urgency(b)));
    }
    if (!name) return [...operators, ...places.toSorted((a, b) => urgency(a) - urgency(b)).map(itemOf)];

    const word = bare(name);
    const full = isInside ? storedAs(`@${name}`) : /^[@#]/.test(name) ? storedAs(name) : `#${name}`;
    const rank = (title) => fold(title) === fold(full) || fold(title) === fold(`@${name}`) ? 0 : bare(title).startsWith(word) || bare(title).slice(1).startsWith(word) ? 1 : 2;
    const found = places.filter((one) => bare(one.name).includes(word) || saysFullname(one.name, word)).sort((a, b) => rank(a.name) - rank(b.name) || isEnded(a) - isEnded(b) || byLevel(a.name, b.name));
    const isNew = app.can("member") && !known().some((one) => !rank(one.name)) && canBeMade(full);
    const created = isNew ? [{ place: full, title: `Create ${foundAs(full)}`, help: "" }] : [];
    if (over) return upward(found, created);
    if (!queryOf(seeking)) return [...found.map(itemOf), ...operators, ...created];
    const kinds = Map.groupBy(found.filter((one) => viewOf(app.views(), one.name)?.kind !== "pages"), kindOf); // the plugin of the pages finds them, with what they say
    const results = [...[...kinds].flatMap(([title, all]) => group(title, title, all.map(itemOf))), ...foundItems()];
    return [...operators, ...results, ...(results.length || operators.length ? [] : nothing()), ...created];
  }

  /** The one that Enter takes before the arrows move. */
  const best = () => seeking.over && !seeking.list ? items().length - 1 : firstOf(items());

  /** Asks again if what is looked for changed, and chooses the best one. */
  function follow() {
    seeking.chosen = seeking.list || seeking.pieces.length || lookedFor(seeking.text) ? best() : -1;
    if (seeking.asked !== queryOf(seeking)) seeking.asking ??= ask(seeking);
  }
  /** Changes what is written, which the field has to take: `turn` says that it is another one. */
  function write(text, pieces = []) {
    const has = new Set(seeking.pieces.map(textOf));
    seeking.pieces = [...seeking.pieces, ...pieces.map(({ name, value }) => ({ name, value: foundAs(value) })).filter((piece) => !has.has(textOf(piece)))]; // a field that did not take what was written in it brings them again
    seeking.text = seeking.start = text;
    seeking.turn++;
    follow();
  }

  const begin = (opened) => {
    seeking = { place: true, asked: "", turn: 0, pieces: [], ...opened };
    state.notice = "";
  };

  /** @param {(text: string) => any[]} list */
  const openList = (list, { start = "", hint, heading, isKeys = false, over, about, chosen = firstOf(list("")) }) => begin({ start, text: start, hint, chosen, list, heading, isKeys, over, about });

  /** The place of what is written while no conversation is open and none is picked. */
  function openUsual() {
    const { usual } = app.me().sidebars;
    const keep = (channel) => app.call("PUT /usual", { channel }).catch(({ message }) => { state.notice = message; }).finally(redraw);
    const each = { id: "each", title: "Choose each time", help: usual ? "" : "Chosen now", run: () => keep() };
    const all = placesFor(true).map((place) => ({ ...itemOf(place), ...(place.id === usual && { help: "Chosen now" }), run: () => keep(place.id) }));
    openList((text) => {
      const word = bare(lookedFor(text));
      return [...(word ? [] : [each]), ...all.filter(({ title }) => bare(title).includes(word))];
    }, { heading: USUAL, hint: "channel or @agent" });
  }

  return {
    asked: () => seeking,
    openUsual,
    /** The same field for another `list`, which gives its items for what is written: each one with what to `run`, or a `header`. `isKeys` says that the title of each one is a key, and `over` the button that it opens over, if it is not alone, with what there is to know `about` it. */
    openList,
    /** Looks for what a channel has inside by its name, in all its levels and also in what is archived. */
    openInside(id) {
      const above = app.placeName(id);
      const inside = known().filter(({ name }) => name !== above && isWithin(name, above) && viewOf(app.views(), name)?.kind !== "pages").map((place) => ({ ...itemOf(place), title: place.name.slice(above.length + 1), run: () => go(place.id) }));
      openList((text) => inside.filter(({ title }) => bare(title).includes(bare(whole(lookedFor(text))))), { heading: `Search in ${shownPlace(app, above)}`, hint: "the name of a subchannel" });
    },
    /** Where what is written runs, over the button of the computer. */
    openHosts() {
      const all = app.hosts(here()).map((one) => ({ ...one, title: one.short, help: "" }));
      const start = app.computer().value;
      openList((text) => {
        const found = text === start ? all : all.filter(({ title }) => title.toLowerCase().includes(text.trim().toLowerCase()));
        return found.length ? found : [NOBODY];
      }, { over: "host", start, heading: "Where it runs", hint: "Where it runs", about: [...all.map(({ about }) => about), ...app.computer().lines].filter(Boolean).join("\n"), chosen: Math.max(0, all.findIndex(({ checked }) => checked)) });
    },
    /**
     * @param {string} [given] what is already written, like #trips/
     * @param {{ stays?: boolean, missing?: boolean }} [how] whether it only says who the next message goes to, and whether one was sent without saying it
     */
    open(given, { stays, missing, pieces = [] } = {}) {
      const over = given === undefined ? "place" : undefined; // from the name over the field, which is what is written in
      const start = given ?? app.titleOf(here()).replace(/^#/, "");
      begin({ start, text: start, stays, over, missing, pieces, ...(missing ? { heading: "A channel is missing", hint: NOWHERE } : { hint: "channel or @agent" }) });
      seeking.chosen = best();
      if (pieces.length) seeking.asking = ask(seeking);
    },
    /** Takes away one of the operators, or the last one. */
    drop(index = seeking?.pieces.length - 1) {
      if (!seeking?.pieces[index]) return;
      seeking.pieces = seeking.pieces.toSpliced(index, 1);
      seeking.turn++;
      seeking.start = seeking.text;
      follow();
    },
    leave() { seeking = undefined; },
    /** What is written now, and a `step` up or down in what fits. */
    type(text, step) {
      if (!seeking) return;
      if (text !== seeking.text) {
        const { pieces, rest } = seeking.list || seeking.stays ? { pieces: [], rest: text } : takeOperators(text);
        if (pieces.length) write(rest, pieces);
        else {
          seeking.text = text;
          follow();
        }
      }
      const all = step ? items() : [];
      if (!all.every(({ header }) => header)) do seeking.chosen = (Math.max(seeking.chosen, step > 0 ? -1 : 0) + step + all.length) % all.length; while (all[seeking.chosen].header);
    },
    /** What Tab does: it completes the operator that is chosen, or the first one that is offered for what is being written. @returns {boolean} whether there was one */
    complete() {
      if (!seeking) return false;
      const all = items();
      const isOffered = ({ piece, writes } = {}) => Boolean(piece || writes);
      const at = isOffered(all[seeking.chosen]) ? seeking.chosen : lastWord(seeking.text) ? all.findIndex(isOffered) : -1;
      if (at >= 0) void this.finish(at);
      return at >= 0;
    },
    near(index) { if (seeking && !items()[index]?.header) seeking.chosen = index; },
    drawer: () => seeking && { items: items(), chosen: seeking.chosen, about: seeking.about },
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
      const { id, run, header, piece, writes, place = mine?.stays && typeof id === "string" ? id : undefined } = (mine && items()[index]) ?? {};
      if (piece || writes) { // it is still open, with that written
        const before = mine.text.slice(0, mine.text.length - lastWord(mine.text).length);
        write(before + (writes ?? ""), piece ? [piece] : []);
        return redraw();
      }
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
        else if (mine.stays) app.aim(id);
        else go(id);
        if (seeking === mine) seeking = undefined;
      } catch ({ message }) { state.notice = message; }
      mine.sent = false;
      redraw();
    },
  };
}
