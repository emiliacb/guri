/** Where to go to a channel or to a private conversation, or to create one: in Search, in a popup next to what asked for it, or on a phone in a sheet. */
import { NOWHERE } from "/ui.js";
import { element } from "./element.js";
import { createFinder } from "./finder.js";
import { phone } from "./phone.js";
import { createSheet } from "./sheet.js";
import "./sdk.js";

/**
 * @param {object} options
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {ReturnType<typeof import("./search.js").createSearch>} options.search
 * @param {(small: { start: string, over?: "place" | "host" }) => Element} options.anchor where it goes when nothing was pressed
 * @param {() => boolean} options.byKeys
 * @param {() => void} options.close
 */
export function createPlaces({ app, navigation, search, anchor, byKeys, close }) {
  const finder = createFinder(app, navigation);
  const { input, seek } = finder;
  const content = element("ui-popover-content", "popup places", finder.node);
  const { ariaLabel: label, placeholder } = input;
  const popover = element("ui-popover", "", content);
  let asked; // what createNavigation() asks for, while this is open
  let shown; // search, popup or sheet
  let from;
  let named; // the chooser whose name is written in its place

  /** Where the name is, which the CSS of the field that takes its place counts from. The name keeps the room of what is written, and the keyboard of a phone moves it. */
  function locate() {
    if (!named) return;
    named.said.dataset.typed = input.value || input.placeholder;
    const [box, said, bar] = [named, named.said, named.closest("#where")].map((node) => node.getBoundingClientRect());
    const left = Math.max(8, Math.min(box.left, innerWidth - 288));
    for (const [what, at] of Object.entries({ left, bar: bar.top, "name-left": box.left - left - 1, "name-top": box.top - bar.top, "name-width": box.width, "name-height": box.height, "text-left": said.left - box.left, "text-width": said.width })) content.style.setProperty(`--${what}`, `${at}px`);
  }

  /** The name that is being written in its place, or none. */
  function take(chooser) {
    named?.removeAttribute("aria-expanded");
    named = chooser;
    named?.setAttribute("aria-expanded", "true");
  }

  content.setAttribute("align", "start");
  content.setAttribute("side-offset", "4");
  content.setAttribute("initial-focus", "none");
  content.setAttribute("final-focus", "none");
  document.body.append(popover);
  input.addEventListener("input", locate);
  seek.addEventListener("click", ({ target }) => { if (named && target !== input) navigation.leave(); });
  for (const moves of [window, window.visualViewport]) moves.addEventListener("resize", () => { if (asked) locate(); });
  popover.addEventListener("openchange", ({ detail }) => { if (!detail.value && shown === popup && navigation.small() === asked) navigation.leave(); });

  const popup = {
    open(now, place) {
      const { missing, heading, hint } = now;
      content.append(finder.node);
      seek.hidden = false;
      const over = place.matches(".chooser") && now.over;
      content.setAttribute("side", place.matches(".chooser") && app.state.channel !== null ? "top" : "bottom");
      content.classList.toggle("over", Boolean(over));
      seek.firstElementChild.hidden = Boolean(over);
      content.classList.toggle("missing", Boolean(missing));
      input.ariaInvalid = missing ? "true" : null;
      input.ariaLabel = missing || now.list ? heading : label;
      input.placeholder = over === "place" ? NOWHERE : now.list ? hint : placeholder;
      take(over ? place : undefined);
      popover.api.open({ anchor: place });
    },
    update(now) {
      finder.update(now);
      locate();
    },
    close() {
      take();
      popover.api.close();
    },
  };

  const takes = ({ over }) => !over || byKeys();
  const low = createSheet("Places", { byKeys, leave: () => navigation.leave() });
  low.content.classList.add("places");
  input.addEventListener("click", () => { if (shown === sheet && asked.over && input.value === asked.start) input.select(); }); // the finger leaves the cursor in the name that is there
  const sheet = {
    open({ missing, heading, list, over }) {
      low.content.append(finder.node);
      seek.firstElementChild.hidden = false;
      seek.hidden = over === "host" && !byKeys(); // they are few
      input.ariaLabel = label;
      input.placeholder = placeholder;
      if (!takes({ over })) document.activeElement.blur(); // the list is seen whole, without the keyboard, until its field is touched
      low.show(true, missing || list ? heading : over ? NOWHERE : label);
    },
    update: (now) => finder.update(now, takes(now)),
    close: () => low.show(false),
  };

  return {
    /** What it opens from, the next time. */
    from(node) { from = node; },
    update() {
      const small = navigation.small();
      const now = small?.place && (!small.list || small.over) ? small : undefined;

      if (now !== asked) {
        const place = now && (from?.offsetWidth && !from.closest(".drawer") ? from : anchor(now)); // a drawer leaves, and it would close with it
        const before = shown;
        shown = !now ? undefined : place === search.node ? search : phone.matches ? sheet : popup;
        asked = now;
        if (before !== shown) before?.close();
        shown?.open(now, place);
        if (!now) from = undefined;
        if (!now && [popup, sheet].includes(before)) close();
      }
      shown?.update(asked);
    },
  };
}
