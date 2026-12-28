/** The column at the left of what is in the center, with a line at its side: the filters of a board, or the places around what is open. */
import { element } from "./element.js";
import { glide, rest, slide } from "./motion.js";
import { ON_ITS_SIDE } from "./phone.js";

/** Where there is no room for it. */
export const NARROW = matchMedia(`(max-width: 759.98px), ${ON_ITS_SIDE}`);

/** @param {{ conversation: HTMLElement, name: string }} options */
export function createColumn({ conversation, name }) {
  const node = Object.assign(element("aside", "column"), { ariaLabel: name, hidden: true, inert: true });
  conversation.append(node);

  const beside = () => new Map([...conversation.children].filter((one) => !one.matches("#header, .column") && one.checkVisibility()).map((one) => [one, one]));

  return {
    node,
    /** What is beside it goes to its new place at once. If it `moves` it slides there with it, from where it is seen if it was still moving. */
    show(is, moves) {
      if (is !== node.inert) return;
      const go = moves && document.documentElement.dataset.by !== "keys" ? glide(beside(), 200) : undefined;
      node.inert = !is;
      conversation.classList.toggle("columned", Boolean(conversation.querySelector(":scope > .column:not([inert])")));
      if (go) {
        node.hidden = false;
        slide(node, "left", is, () => { node.hidden = !is; });
        go(beside());
      } else {
        rest(node);
        beside().forEach(rest);
        node.hidden = !is;
      }
    },
  };
}
