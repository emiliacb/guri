/** How a sidebar without a place beside the conversation comes out to a part that is carried, and goes back. What is between the two only takes its new width when it is still. */
import { isCalm } from "./motion.js";
import { Spring, moveOf, within } from "./spring.js";

const PEEK = 84; // pixels, the most that is seen before the part is over it
const NEAR = 420; // pixels from the edge of the page

/**
 * @param {object} options
 * @param {HTMLElement} options.chat
 * @param {Record<string, HTMLElement>} options.nodes
 * @param {(where: string) => number} options.wideOf
 * @param {(where: string, isOut: boolean) => void} options.settled it stays out, or in its edge
 */
export function createReach({ chat, nodes, wideOf, settled }) {
  const outs = new Map(); // by side, how much of it is seen
  const isIn = {}; // whether it had a place beside the conversation when it began to move
  const header = chat.querySelector("#header");
  const middle = [...chat.querySelectorAll("#goal, #center, #view, footer, #recent")];

  function clear() {
    for (const node of [header, ...middle]) node.style.transform = "";
  }

  /** The bar goes with the left one, and what is in the middle of the page stays in the middle. */
  function shift() {
    const [left, right] = ["left", "right"].map((where) => outs.has(where) ? outs.get(where).x - (isIn[where] ? wideOf(where) : 0) : 0);
    header.style.transform = left ? moveOf(left, 0) : "";
    for (const node of middle) node.style.transform = left - right ? moveOf((left - right) / 2, 0) : "";
  }

  function put(where) {
    const node = nodes[where];
    node.hidden = false;
    node.classList.add("reaching");
    const away = wideOf(where) - outs.get(where).x;
    node.style.transform = away ? moveOf(where === "left" ? -away : away, 0) : "";
  }

  return {
    has: (where) => outs.has(where),
    areStill: () => [...outs.values()].every(({ still }) => still),
    /** @param {{ isOut: boolean, isWanted: boolean, away: number }} how `isOut` is whether it is beside the conversation now, and `away` how far the hand is from its edge */
    go(where, { isOut, isWanted, away }) {
      const near = within(1 - away / NEAR);
      const to = isWanted ? wideOf(where) : PEEK * near * near * (3 - 2 * near);
      let out = outs.get(where);
      if (!out) {
        if (isWanted === isOut && (isOut || !to)) return;
        outs.set(where, out = new Spring(isOut ? wideOf(where) : 0));
        isIn[where] = isOut;
      }
      if (out.to !== to) out.go(to, { now: isCalm() });
      put(where);
    },
    step(seconds) {
      let isOn = false;
      for (const [where, out] of [...outs]) {
        const moved = out.step(seconds);
        isOn ||= moved;
        put(where);
        const isWhole = out.to === wideOf(where);
        if (moved || (out.to && !isWhole)) continue;
        outs.delete(where);
        Object.assign(nodes[where].style, { transform: "" });
        nodes[where].classList.remove("reaching");
        settled(where, isWhole);
      }
      if (outs.size) shift();
      else if (header.style.transform || middle.some(({ style }) => style.transform)) clear();
      return isOn;
    },
  };
}
