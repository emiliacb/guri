/** How a sidebar without a place beside the conversation comes out over it to a part that is carried, and goes back. Nothing below it moves meanwhile. */
import { isCalm } from "./motion.js";
import { Spring, moveOf, within } from "./spring.js";

const PEEK = 84; // pixels, the most that is seen before the part is over it
const NEAR = 420; // pixels from the edge of the page

/**
 * @param {object} options
 * @param {Record<string, HTMLElement>} options.nodes
 * @param {(where: string) => number} options.wideOf
 * @param {() => void} options.settled one stays out, or in its edge
 */
export function createReach({ nodes, wideOf, settled }) {
  const outs = new Map(); // by side, how much of it is seen
  let isHeld = false; // a part is in the hand, and until it is left no sidebar takes its place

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
    hold(is) { isHeld = is; },
    /** @param {{ isOut: boolean, isWanted: boolean, away: number }} how `isOut` is whether it is beside the conversation now, and `away` how far the hand is from its edge */
    go(where, { isOut, isWanted, away }) {
      const near = within(1 - away / NEAR);
      const to = isWanted ? wideOf(where) : PEEK * near * near * (3 - 2 * near);
      let out = outs.get(where);
      if (!out) {
        if (isWanted === isOut && (isOut || !to)) return;
        outs.set(where, out = new Spring(isOut ? wideOf(where) : 0));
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
        if (moved || isHeld || (out.to && !isWhole)) continue;
        outs.delete(where);
        Object.assign(nodes[where].style, { transform: "" });
        nodes[where].classList.remove("reaching");
        settled();
      }
      return isOn;
    },
  };
}
