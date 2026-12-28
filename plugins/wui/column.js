/** The column at the left of what is in the center, with a line at its side: the filters of a board, or the places around what is open. */
import { element } from "./element.js";
import { glide, pop, rest, slide } from "./motion.js";
import { ON_ITS_SIDE } from "./phone.js";

/** Where the filters of a board have no room beside it, and what is open has none for the places around it. */
export const NARROW = matchMedia(`(max-width: 759.98px), ${ON_ITS_SIDE}`);

/** @param {{ conversation: HTMLElement, name: string }} options */
export function createColumn({ conversation, name }) {
  const node = Object.assign(element("aside", "column"), { ariaLabel: name, hidden: true, inert: true });
  conversation.append(node);

  const beside = () => new Map([...conversation.children].filter((one) => !one.matches("#header, .column, .edge") && one.checkVisibility()).map((one) => [one, one]));

  let now; // how it is seen

  return {
    node,
    /**
     * What is beside it goes to its new place at once. If it `moves` it slides there with it, from where it is seen if it was still moving.
     * @param {"beside" | "over" | undefined} how `over` is a popup, which moves nothing
     */
    show(how, moves) {
      if (how === now) return;
      const is = Boolean(how);
      const pops = (how ?? now) === "over";
      const goes = moves && document.documentElement.dataset.by !== "keys";
      const go = goes && !pops ? glide(beside(), 200) : undefined;
      now = how;
      node.inert = !is;
      if (is) node.classList.toggle("over", pops);
      conversation.classList.toggle("columned", Boolean(conversation.querySelector(":scope > .column:not([inert], .over)")));
      const done = () => { node.hidden = !is; };
      if (goes) node.hidden = false;
      if (goes && pops) pop(node, is, done);
      else if (go) {
        slide(node, "left", is, done);
        go(beside());
      } else {
        rest(node);
        beside().forEach(rest);
        node.hidden = !is;
      }
    },
  };
}
