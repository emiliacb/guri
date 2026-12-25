/** What is in the center in the place of the conversation. What there is comes from createCenter() of the navigation. */
import { boardTree, listTree } from "./views.js";

const titled = (words) => words.charAt(0).toUpperCase() + words.slice(1);

/**
 * @param {{ app: any, navigation: any, menu: any, form: any, redraw: () => void }} options
 */
export function createCenter({ app, navigation, menu, form, redraw }) {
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

  const does = {
    leave: () => center.leave(),
    run(id, i) {
      const { title, actions } = find(id);
      if (actions[i]) ask(title, actions[i]);
    },
    menu(id) {
      const { title, actions } = find(id);
      menu.open(title, () => [actions.map((action) => ({ title: titled(action.title), run: () => ask(title, action) }))], { key: `card ${id}` });
    },
    /** Does the first thing of what the arrows chose. */
    enter() {
      const id = center.chosen();
      if (id === undefined) return;
      if (center.covers()) does.run(id, 0);
      else center.run(id);
    },
  };

  return {
    act: (what, ...given) => does[what]?.(...given),
    /** What is there, with the facts of its view, or nothing. */
    now() {
      const view = center.shown();
      const known = view && app.views().find(({ path, kind }) => path === view.path && kind !== "pages");
      if (view && !known) state.center = undefined; // its plugin was taken away, or it is of a kind that is not drawn here
      return known && { ...known, view };
    },
    isAlone: center.covers,
    /** The letters do more with what is chosen. */
    keys() {
      const chosen = center.stops().find(({ id }) => id === center.chosen());
      const pressed = Object.fromEntries(["up", "down", "left", "right", "escape", "ctrl+x"].map((key) => [key, ["press", key]]));
      const more = chosen?.does.map(({ key }, i) => [key, center.covers() ? ["center", "run", chosen.id, i] : ["press", key]]).filter(([key]) => key) ?? [];
      return chosen ? { ...pressed, enter: ["center", "enter"], ...Object.fromEntries(more) } : pressed;
    },
    /** Whether something in it has a clock. */
    isLive: () => (center.shown()?.columns ?? []).some(({ cards }) => cards.some(({ live }) => live)),
    tree({ view, title }, room) {
      return view.kind === "board" ? boardTree(app, view, center.chosen(), room) : listTree(view, center.chosen());
    },
  };
}
