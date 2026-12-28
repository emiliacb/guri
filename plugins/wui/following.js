/** The address goes after what is on the screen, and what is on the screen after the address. */
import { addressOf } from "./address.js";

/** @param {{ app: any, navigation: any, address: ReturnType<typeof import("./address.js").createAddress> }} options */
export function createFollowing({ app, navigation, address }) {
  const { state } = app;
  let shown; // the address of what is on the screen, and its `channel` and `center`

  /** Of the view in the center, or else of the conversation. */
  function wanted() {
    const { path, inside, id = inside } = state.center?.path ? state.center : navigation.center.beside() ? state.beside : {};
    return path ? [path.replace("GET /", ""), ...(id === undefined ? [] : [encodeURIComponent(id)])].join("/") : addressOf(app.placeName(state.channel));
  }

  /** What is on the screen and the address say the same: the one that changed since the last time changes the other. */
  function follow() {
    const here = address.here();
    const viewAt = (name) => app.views().find(({ path }) => path === `GET /${name}`);
    const pathAt = (name) => viewAt(name)?.path ?? (navigation.parts.places().links.includes(name) ? name : undefined);
    let lost = false;
    if (here !== shown?.address) {
      const [, list, row] = here.match(/^([^/@]+)\/([^/]+)$/) ?? [];
      const path = pathAt(here);
      const id = app.places().find(({ name }) => addressOf(name) === here)?.id ?? null;
      const beside = row && viewAt(list)?.kind !== "pages" ? viewAt(list)?.path : undefined;
      lost = Boolean(here) && !path && !beside && id === null;
      if (beside) {
        const { items, loaded } = app.view(beside, true);
        if (!loaded) return void (state.center = { path: beside }); // the address stays until its rows are here
        const one = items.find((item) => String(item.id) === decodeURIComponent(row));
        if (one?.beside || one?.actions[0]?.folds) navigation.center.openRow(beside, one);
        else state.center = { path: beside };
      } else if (path) {
        state.beside = undefined;
        navigation.center.open(path);
      }
      else if (!shown) state.channel = id; // the page was loaded again: the one that was kept is only for what closes a page or a view
      else if (id !== state.channel || state.center || state.beside) navigation.open(id);
      if (lost) state.notice = "There is nothing at that address, or you cannot read it";
    } else if (state.center?.path && !pathAt(state.center.path.replace("GET /", ""))) state.center = undefined;
    const now = { address: wanted(), channel: state.channel, center: state.center && [state.center.path, state.center.inside].join() };
    const renamed = shown && now.channel === shown.channel && now.center === shown.center;
    if (now.address !== here) address.show(now.address, lost || renamed);
    shown = now;
  }

  return {
    follow,
    /** The address is the one of what is under a page that was left. */
    leave() { if (address.here() !== wanted()) address.show(wanted()); },
  };
}
