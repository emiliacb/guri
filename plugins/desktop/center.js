/** What is in the center in the place of the conversation, or around it if it is a page. What there is comes from createCenter() of the navigation. */
import { pagesTree } from "./pages.js";
import { boardTree, listTree, logTree } from "./views.js";

const titled = (words) => words.charAt(0).toUpperCase() + words.slice(1);

/**
 * @param {{ app: any, navigation: any, menu: any, form: any, edits: any, redraw: () => void }} options
 */
export function createCenter({ app, navigation, menu, form, edits, redraw }) {
  const { state } = app;
  const { center } = navigation;
  const find = (id) => {
    const { rows, columns } = center.shown();
    return (rows ?? columns.flatMap(({ cards }) => cards)).find((one) => one.id === id);
  };

  async function run(action) {
    const { path } = center.shown();
    const output = await app.call(action.path, action.input);
    if (Number.isInteger(output?.join)) navigation.open(output.join);
    app.refresh(path);
  }

  function ask(title, action) {
    if (action.confirm) return form.open({ title: `${titled(action.title)}: ${title}`, help: `${action.confirm}.`, label: titled(action.title), danger: true, save: () => run(action).catch(({ message }) => message) });
    run(action).catch(({ message }) => { state.notice = message; }).finally(redraw);
  }

  /** The options of the channel on the screen, where `rename` opens the field of its name. A page and a task have theirs only here, and the first page of a view never does. */
  function optionsHere(id, rename) {
    const name = app.placeName(id);
    const isKept = app.views().some(({ channel }) => `#${channel}` === name);
    const isHere = ({ is }) => !["open", "inside", "rename"].includes(is) && (is !== "create" || center.shown()?.kind !== "pages");
    const groups = navigation.options(undefined, id).map((group) => group.filter(isHere));
    const last = groups.pop() ?? [];
    const at = last.findIndex(({ is }) => is === "changes");
    if (!isKept && /^#|\//.test(name)) last.splice(at < 0 ? last.length : at, 0, { title: "Rename…", is: "rename", run: rename });
    return [...groups, last].filter((group) => group.length);
  }

  const does = {
    leave: () => center.leave(),
    /** What changed in a message. */
    log(id) {
      const { author } = app.messages(state.channel).find((one) => one.id === id);
      center.openLog({ path: "GET /messages/:id/log", input: { id }, message: id, title: `Changes of what ${author} wrote` });
    },
    fold: (id) => center.run(id),
    run(id, i) {
      const { title, actions } = find(id);
      if (actions[i]) ask(title, actions[i]);
    },
    /** Does the first thing of what the arrows chose. A message is written again in its place, if it can be. */
    enter() {
      const id = center.chosen();
      if (id === undefined) return;
      if (center.covers() && !state.center.log) does.run(id, 0);
      else if (state.center?.log) does.fold(id);
      else if (edits.startOn(id)) center.rest();
      else does.follow(id);
    },
    /** To a page, a link of a page or a task. */
    follow: (id) => center.run(id),
    turn(by) {
      const { pages } = center.shown();
      center.run(`page ${pages[(pages.findIndex(({ channel }) => channel === state.channel) + by + pages.length) % pages.length].channel}`);
    },
    inside(channel) {
      const { title } = center.shown().pages.find((one) => one.channel === channel);
      navigation.changes.ask(navigation.changes.placeOf({ id: channel, name: app.placeName(channel) }));
      menu.open(title, () => navigation.options(undefined, channel).map((group) => group.filter(({ is }) => is !== "open" && is !== "inside")).filter((group) => group.length), { key: `more of ${channel}` });
    },
  };

  return {
    act: (what, ...given) => does[what]?.(...given),
    /** What is there, with the facts of its view, or nothing. */
    now() {
      const view = center.shown();
      if (view?.kind === "log") return { path: view.title, title: view.title, view };
      const known = view && app.views().find(({ path }) => path === view.path);
      if (view && !known) state.center = undefined; // its plugin was taken away
      return known && { ...known, view };
    },
    /** The rest have a field where the person writes. */
    isAlone: center.covers,
    optionsHere,
    /** The arrows go through the pages, until Ctrl+X gives them what is on the page. The letters do more with what is chosen. */
    keys() {
      const chosen = center.stops().find(({ id }) => id === center.chosen());
      const pressed = Object.fromEntries(["up", "down", "left", "right", "escape", "ctrl+x"].map((key) => [key, ["press", key]]));
      const more = chosen?.does.map(({ key }, i) => [key, key === "e" && !center.covers() ? ["center", "enter"] : center.covers() ? ["center", "run", chosen.id, i] : ["press", key]]).filter(([key]) => key) ?? [];
      return chosen ? { ...pressed, enter: ["center", "enter"], ...Object.fromEntries(more) } : { up: ["center", "turn", -1], down: ["center", "turn", 1], "ctrl+x": pressed["ctrl+x"] };
    },
    /** Whether something in it has a clock. */
    isLive: () => (center.shown()?.columns ?? []).some(({ cards }) => cards.some(({ live }) => live)),
    tree({ view, title }, room) {
      if (view.kind === "pages") return pagesTree(app, view, { edits, naming: center.naming(), chosen: center.chosen() });
      if (view.kind === "log") return logTree(app, view, center.chosen());
      return (view.kind === "board" ? boardTree(app, view, center.chosen(), room) : listTree(view, center.chosen()));
    },
  };
}
