/** The field of Search in the header. What it finds is in the same box, which grows from its place over the page and goes back to it: popups.css counts its size from --open and from what is measured here. On a phone it has all the page. */
import { button, element, named } from "./element.js";
import { createFinder } from "./finder.js";
import { icon } from "./icon.js";
import { signs } from "./shortcuts.js";

const WIDE = 520;
const BESIDE = 8; // pixels to the edges of the screen
const SEEK = 43; // how tall the row of the field is in popups.css while it is open, or more if its operators take two lines

/** @param {{ app: any, navigation: any, open: () => void, close: () => void }} on */
export function createSearch({ app, navigation, open, close }) {
  const finder = createFinder(app, navigation);
  const { input, seek } = finder;
  const list = finder.node.querySelector(".options");
  const keys = element("kbd");
  const end = named(button("leave", "icon-button leave", icon("x")), "Close the search");
  const box = element("div", "search", finder.node, end);
  const node = element("div", "find", box); // keeps the room of the field in the header
  const isOpen = () => box.hasAttribute("data-open");

  const moves = () => box.getAnimations({ subtree: true }).filter((one) => one instanceof CSSTransition);
  const rest = () => { for (const one of moves()) one.finish(); };

  seek.append(keys);
  end.addEventListener("click", navigation.leave);
  box.popover = "manual"; // so it is over all while it is open
  setOpen(false);
  new MutationObserver(() => { if (input.ariaExpanded !== String(isOpen())) input.ariaExpanded = String(isOpen()); }).observe(input, { attributeFilter: ["aria-expanded"] }); // UI SDK says that its list is always open

  /** As the other small fields, it is one only while something is written in it. */
  function setOpen(is) {
    box.toggleAttribute("data-open", is);
    input.classList.toggle("small", is);
    input.ariaExpanded = String(is);
  }

  function measure() {
    const { left, top, right, width, height } = node.getBoundingClientRect();
    const wide = Math.min(WIDE, innerWidth - 2 * BESIDE);
    const to = Math.max(BESIDE, Math.min(right, innerWidth - BESIDE) - wide);
    for (const [what, at] of Object.entries({ left, top, width, height, wide, to })) box.style.setProperty(`--from-${what}`, `${at}px`);
  }
  const fit = () => box.style.setProperty("--from-tall", `${finder.node.offsetHeight - seek.offsetHeight + Math.max(SEEK, seek.offsetHeight)}px`);
  new ResizeObserver(fit).observe(finder.node);
  addEventListener("resize", () => { if (box.matches(":popover-open")) measure(); });

  function ask(event) {
    if (isOpen()) return;
    if (event.type === "keydown") {
      if (!["Enter", "ArrowDown", "Escape"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") return close();
    }
    open();
  }
  seek.addEventListener("click", ask);
  box.addEventListener("keydown", ask, { capture: true });
  input.addEventListener("beforeinput", ask); // the letter goes on to the field, which is open by then
  addEventListener("pointerdown", ({ target }) => { if (isOpen() && !box.contains(target)) navigation.leave(); }, { capture: true });
  box.addEventListener("focusout", ({ relatedTarget }) => { if (isOpen() && relatedTarget && !box.contains(relatedTarget)) navigation.leave(); });

  return {
    node,
    update: finder.update,
    /** The keys that open it, in the closed field. */
    hint() { keys.textContent = signs(navigation.shortcuts.hintsOf("Anywhere", "search")[0].text.split(" ")[0]); },
    open(asked) {
      const isMoving = box.matches(":popover-open");
      measure();
      if (!isMoving) box.showPopover();
      box.classList.add("places");
      finder.update(asked);
      fit();
      if (!isMoving) rest(); // it is drawn closed first, or it would not grow
      setOpen(true);
    },
    close() {
      const isElsewhere = document.activeElement !== document.body && !box.contains(document.activeElement);
      setOpen(false);
      finder.clear();
      input.blur();
      if (!isElsewhere) close();
      requestAnimationFrame(() => { // the header is drawn by then, and its button can have another place
        if (isOpen()) return;
        measure();
        Promise.all(moves().map(({ finished }) => finished)).then(() => {
          if (isOpen()) return;
          box.classList.remove("places");
          box.hidePopover();
          rest();
          list.replaceChildren();
        }, () => {}); // it opened again halfway
      });
    },
  };
}
