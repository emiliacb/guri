/** What is in the center in the place of the conversation, or around it if it is a page. What there is comes from createCenter() of the navigation. */
import { addressOf, headingStart, placeBefore, partId } from "guri/ui";
import { placesRows } from "./column.js";
import { clearButton, filterBar, filterRows } from "./filters.js";
import { ROOM } from "./format.js";
import { HEAD, pageKey, pagesTree } from "./pages.js";
import { besideTree, boardTree, listTree, changeKey, logTree, placesTree, profileTree, titled } from "./views.js";

const BESIDE = 960; // the narrowest center with the titles of a page at its side, beside its text in the middle

/**
 * @param {{ app: any, window: any, navigation: any, column: any, shift: any, menu: any, form: any, format: any, edits: any, writing: any, previews: any, redraw: () => void, saved: any, save: (changes: any) => void }} options `column` is what createColumn() gives, and `writing` what createWriting() has
 */
export function createCenter({ app, window, navigation, column, shift, menu, form, format, edits, writing, writer, naming, previews, redraw, saved, save }) {
  const { state } = app;
  const { center } = navigation;
  let read; // the page that is only read
  let carried; // the row that the mouse has
  const find = (id) => {
    const { rows, columns } = center.shown();
    return (rows ?? columns.flatMap(({ cards }) => cards)).find((one) => one.id === id);
  };

  function boardWith(view, room, moves) {
    const { path, filters } = view;
    const draw = (width) => boardTree(app, view, center.chosen(), width, moves, view.note && filters?.on > 0 && clearButton());
    return filters ? column(path, { isOpen: filters.open, room, draw, inside: () => [filterRows(app, filters, center.chosen())] }) : draw(room);
  }

  const movesOf = (id) => ({
    ...(center.canTake(id) && { carries: { to: "center", id }, tells: ["center", "carry", id] }),
    ...(carried !== undefined && center.takes(carried, id) && { takes: ["center", "into", id] }),
  });

  async function run(action) {
    if (typeof action.open === "string") return window.send({ open: action.open });
    if (action.save) return navigation.download(action.path, action.input);
    const { path } = center.shown();
    const output = await app.call(action.path, action.input);
    const address = action.open && addressOf(output?.open);
    if (address) window.send({ open: address });
    if (Number.isInteger(output?.join)) navigation.open(output.join);
    app.refresh(path);
  }

  function ask(title, action) {
    if (action.confirm) return form.open({ title: `${titled(action.title)}: ${title}`, help: `${action.confirm}.`, label: titled(action.title), danger: true, save: () => run(action).catch(({ message }) => message) });
    run(action).catch(({ message }) => { state.notice = message; }).finally(redraw);
  }

  let titles = { was: [0, false, false] }; // what the window said last of the titles of a page, and of which one
  let isClosed = Boolean(saved.titlesClosed); // the list at the side of a page
  const marked = () => center.reading(titles.was[0], titles.count, titles.was[1], titles.was[2]);

  const does = {
    read(...was) { titles.was = was; },
    titles() {
      if (titles.isWide) {
        save({ titlesClosed: isClosed = !isClosed });
        return redraw();
      }
      menu.open("On this page", () => [center.shown().page.outline.map(({ title }, i) => ({ title, cut: true, checked: i === marked(), run() { center.run(`heading ${i}`); redraw(); } }))], { key: "on this page", align: "end", long: true });
    },
    leave: () => center.leave(),
    profile: (name) => center.openProfile(name),
    picture: (name) => window.send({ pick: { title: "Change picture", do: ["picture", name] } }),
    animal: (name) => center.setPicture(name),
    /** What changed in a message. */
    log(id) {
      const { called } = app.messages(state.channel).find((one) => one.id === id);
      center.openLog({ path: "GET /messages/:id/log", input: { id }, message: id, title: `Changes of what ${called} wrote` });
    },
    /** What can be done with a message. */
    more(id) {
      const { does, message } = center.stops().find((one) => one.id === id);
      menu.open(message.called, () => [does.filter(({ name }) => name).map(({ name, image, key }) => ({ title: name, image, run: () => key === "e" ? edits.startOn(id) : center.run(id, key) }))], { key: `more ${id}`, align: "end" });
    },
    fold: (id) => center.run(id),
    /** Shows the lines of a folded part that was pressed. */
    lines(id, part) {
      center.run(partId(id, part));
      center.forget();
    },
    /** Leaves a card in the column `to`, before the one that is `below` there, or after all of them. */
    move: (to, { id }, below) => center.move(id, to, center.takesPlace(id, to) ? placeBefore(center.shown().columns[to].cards, id, below) : undefined),
    /** Leaves a row in the one with the id `to`. */
    into: (to, { id }) => void center.moveInto(id, to),
    /** @param {"start" | "end"} step What was left somewhere was said before its end. */
    carry(id, step) { carried = step === "start" ? id : undefined; },
    day(day) {
      center.forget();
      center.shown().filters.calendar?.pick(day);
    },
    turn(months) {
      center.forget();
      center.shown().filters.calendar?.turn(months);
    },
    run(id, i) {
      const { title, actions, beside, icon } = find(id);
      if (icon || (!i && (beside || actions[0]?.folds))) return center.run(id, i ? actions[i].key : undefined);
      if (actions[i]) ask(title, actions[i]);
    },
    /** Does the first thing of what the arrows chose. A message is written again in its place, if it can be. */
    enter() {
      const id = center.chosen();
      if (id === undefined) return;
      if (center.covers() && !state.center.log && find(id)) does.run(id, 0);
      else if (state.center?.log) does.fold(id);
      else if (id === "text") writing.start();
      else if (edits.startOn(id)) center.rest();
      else center.run(id, undefined, true);
    },
    /** To a page, a link of a page or a chat, or another thing that can be done with it, by its key. */
    follow(id, key) {
      center.forget();
      center.run(id, key);
    },
    link(to) {
      center.rest();
      center.follow(to);
    },
    write() {
      if (titles.was[2]) writer.beginAt(headingStart(app.state.half?.[center.shown().page.text.id]?.written ?? center.shown().page.text.content.text, marked())); // where one was reading
      writing.start();
    },
    async done() {
      const { channel } = app.state;
      if (!await writing.save(center.shown().page.text) || app.state.channel !== channel) return redraw(); // it stays written, or another thing is seen
      center.show("preview");
      redraw();
    },
    cancel() {
      writing.cancel(center.shown().page.text);
      center.show("preview");
      redraw();
    },
  };

  return {
    act: (what, ...given) => does[what]?.(...given),
    /** What is there, with the facts of its view, or nothing. */
    now() {
      const view = center.shown();
      if (view?.kind === "log" || view?.kind === "profile") return { path: view.title, title: view.title, view };
      return view && { ...(app.views().find(({ path }) => path === view.path) ?? navigation.column()), path: view.path, view };
    },
    /** The data of the row whose conversation is open, if there is one. */
    beside() {
      const open = center.beside();
      return open && besideTree(open, center.chosen(), state.isNarrow);
    },
    /** The rest have a field where the person writes. */
    isAlone: center.covers,
    /** Whether something in the middle waits for the person, with the chats that are there: then what waits in a sidebar is not the nearest one. */
    asks: (chats) => Boolean((!center.covers() && navigation.question.shown()) || (center.shown() ? center.shown().columns?.some(({ cards }) => cards.some(({ needs }) => needs)) : chats.some(({ asks }) => asks))),
    /** The arrows choose, and then the letters do more with what they chose, but not on a page. */
    keys() {
      const chosen = center.stops().find(({ id }) => id === center.chosen());
      const options = chosen && navigation.options("center", chosen.id).length > 0 && { "ctrl+o": ["press", "ctrl+o"] };
      const pressed = Object.fromEntries(["up", "down", "left", "right", "escape", "ctrl+x", ...(["board", "list"].includes(center.shown()?.kind) ? [app.master()] : [])].map((key) => [key, ["press", key]]));
      if (center.holds()) return { ...pressed, enter: ["press", "enter"] };
      const more = center.takesLetters() && chosen?.does.map(({ key }, i) => [key, key === "e" && !center.covers() ? ["center", "enter"] : state.center && !state.center.log && find(chosen.id) ? ["center", "run", chosen.id, i] : ["press", key]]).filter(([key]) => key) || [];
      const found = center.shown()?.kind === "pages" && { "/": ["press", "/"] };
      if (chosen) return { ...pressed, ...found, ...options, enter: ["center", "enter"], ...Object.fromEntries(more) };
      return center.hasKeys() ? { ...pressed, ...found, ...(center.covers() && { enter: ["press", "enter"] }) } : {};
    },
    /** The key of what has to be on the screen. */
    seen() {
      const id = center.seen();
      const { columns, rows } = center.shown() ?? {};
      if (state.center?.log) return changeKey(id);
      return columns?.some(({ cards }) => cards.some((one) => one.id === id)) ? `card ${id}` : rows ? `row ${id}` : id;
    },
    /** Whether something in it has a clock. */
    isLive: () => (center.shown()?.columns ?? []).some(({ cards }) => cards.some(({ live }) => live)),
    tree({ view }, room, moves) {
      if (view.kind === "pages") {
        const written = view.page && { ...writing.update(view.page.text, view.page.mode), isPlain: !window.hasRubric };
        const { channel } = state;
        if (window.hasRubric && written?.isOpen && read === channel) { // what is read stays where it was
          window.send({ hold: pageKey(channel), over: HEAD + ROOM });
          queueMicrotask(() => window.send({ down: true })); // after the tree, which has the field
        }
        read = written && !written.isOpen ? channel : undefined;
        const count = view.page?.outline.length ?? 0;
        if (titles.channel !== channel) titles = { channel, was: [0, false, false] };
        titles.count = count;
        const isWide = room >= BESIDE;
        const at = count ? marked() : 0;
        titles.isWide = isWide;
        titles.row = isWide && !isClosed && count ? `outline ${at}` : undefined;
        return pagesTree(app, view, { written, chosen: center.chosen(), previews: window.hasRubric ? previews : undefined, bar: window.hasRubric && format.pageBar, isWide, room, isClosed, read: at, was: titles.was,
          retyped: naming.at("page title", { size: 28, weight: 600, track: -0.022 }, 33.6, { h: 33.6, grow: 1, basis: 0, shrink: true }) });
      }
      if (view.kind === "log") return logTree(app, view, center.chosen(), window.hasRubric);
      if (view.kind === "profile") return profileTree(app, view, center.chosen());
      if (view.kind === "places") return placesTree(view, center.chosen(), () => placesRows(app, shift, navigation.sidebar("column", true), room));
      return view.kind === "board" ? boardWith(view, room, moves) : listTree(view, center.chosen(), movesOf);
    },
    /** The row of the titles that has to be seen in their list. */
    titleRow: () => titles.row,
    /** What goes over it, in the header. */
    bar: (view, room) => view?.filters && filterBar(view.filters, center.chosen(), room < 640),
  };
}
