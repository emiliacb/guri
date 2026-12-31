/** What closes with Escape and with a click outside. Only what is on top hears them, as in createDismiss() of TUI SDK. */

/**
 * @param {{ drag: any, cancel: () => boolean, settings: any, navigation: any, rail: any, written: () => string, isPassing: () => boolean, redraw: () => void }} options `cancel` leaves what is dragged, `written` is the text of the small field, and `isPassing` whether what has the keys is a sidebar that is only seen while it has them
 */
export function createLayers({ drag, cancel, settings, navigation, rail, written, isPassing, redraw }) {
  const hasList = () => navigation.drawer().items.length > 0;

  /** From the top one to what is always open. `has` says whether what the mouse pressed is in it, and `outside` whether the click only closes it, and does not go on to what is under it. */
  const layers = [
    { isOpen: drag.isOpen, has: () => false, escape: cancel, outside: cancel },
    { isOpen: settings.isOpen, has: (hit) => hit, escape: () => settings.press("escape"), outside: settings.outside },
    { isOpen: navigation.small, has: (hit) => hit?.keeps, escape: navigation.leave, outside() {
      const ends = hasList();
      if (navigation.small().title) navigation.finish(written()); // a click outside keeps another name
      navigation.leave();
      return ends;
    } },
    { isOpen: rail.hasKeys, has: () => false, escape: rail.leave, outside: rail.leave },
    { isOpen: () => true, has: (hit, isOnSide) => hit?.keeps || (isOnSide && !hasList() && !navigation.parts.carried()), escape: () => navigation.press("escape"), outside() {
      const ends = hasList() || isPassing();
      navigation.outside();
      return ends;
    } },
  ];
  const top = () => layers.find(({ isOpen }) => isOpen());

  return {
    escape() {
      top().escape();
      redraw();
    },
    /** @param {{ keeps?: boolean } | undefined} hit what the mouse pressed @param {boolean} isOnSide whether it is in a sidebar @returns {boolean} whether the click ends there */
    outside: (hit, isOnSide) => !top().has(hit, isOnSide) && Boolean(top().outside()),
  };
}
