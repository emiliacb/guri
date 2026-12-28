/** Of the blocks of the conversation on the page only the ones that are seen and a margin are in it. The rest is a gap with their height. */
import { createWindowing } from "./windowing.js";

const MARGIN = 1500; // pixels over and under what is seen
const KEPT = 100; // nodes that are not on the page, so what was formatted is not formatted again

/**
 * @param {HTMLElement} scroll
 * @param {HTMLElement} messages
 */
export function createDrawn(scroll, messages) {
  const windowing = createWindowing({ estimate: 60, margin: MARGIN });
  const nodes = new Map(); // by key, the ones that were drawn last
  let keys = [];

  const drawn = () => [...messages.querySelectorAll(".exchange > :not(.gap)")];

  /** The keys of what has to stay on the page: a selection from end to end, and where something is written or has the keys. */
  function held() {
    const keyOf = (node) => [node, node?.parentElement].map((one) => one?.closest?.(".exchange > *")).find(Boolean)?.key;
    const { isCollapsed, anchorNode, focusNode } = getSelection();
    const ends = isCollapsed ? [] : [anchorNode, focusNode].map((node) => keys.indexOf(keyOf(node)));
    const selected = ends.length && ends.every((index) => index >= 0) ? keys.slice(Math.min(...ends), Math.max(...ends) + 1) : [];
    return [...selected, ...[document.activeElement, messages.querySelector(".body.writing")].map((node) => messages.contains(node) ? keyOf(node) : undefined)];
  }

  return {
    /** A node for a block: the one that it had, if it was drawn before. */
    node(key, make) {
      const node = nodes.get(key) ?? Object.assign(make(), { key });
      nodes.delete(key);
      nodes.set(key, node);
      return node;
    },
    /** The blocks to put on the page, with `keep` in sight, or the end without it, and the ones of `also`. */
    of(blocks, keep, also) {
      keys = blocks.map(({ key }) => key);
      const view = { size: scroll.clientHeight || innerHeight, keep };
      const wanted = [...held(), ...also];
      let parts = windowing.draw(keys, { ...view, also: wanted });
      // What stays at the top is the question of what is seen, however far above it is.
      const asked = parts.flatMap(({ index }, i) => index !== undefined && (!i || parts[i - 1].gap !== undefined) ? [blocks.findLast((block, at) => at <= index && block.asks)?.key] : []);
      parts = windowing.draw(keys, { ...view, also: [...wanted, ...asked] });
      return parts.map(({ index, gap, after }) => gap === undefined ? blocks[index] : { key: `gap ${after}`, type: "gap", height: gap });
    },
    measure() {
      for (const node of drawn()) if (node.offsetHeight && !node.classList.contains("stuck")) windowing.measure(node.key, node.offsetHeight);
      const away = [...nodes].filter(([, node]) => !node.isConnected);
      for (const [key] of away.slice(0, -KEPT)) nodes.delete(key);
    },
    forget: windowing.forget,
    /** What another channel had is made again when it comes back, as what was open in it. */
    leave() {
      nodes.clear();
      windowing.forget();
    },
    /** Whether a selection goes over something that is not on the page. */
    isSplit() {
      const selection = getSelection();
      if (selection.isCollapsed || !messages.contains(selection.anchorNode) || !messages.contains(selection.focusNode)) return false;
      const range = selection.getRangeAt(0);
      return [...messages.querySelectorAll(".gap")].some((gap) => range.intersectsNode(gap));
    },
    /** Whether something that is not on the page is near what is seen. */
    isShort() {
      const { top, bottom } = scroll.getBoundingClientRect();
      return [...messages.querySelectorAll(".gap")].some((gap) => {
        const box = gap.getBoundingClientRect();
        return box.bottom > top - MARGIN * 0.8 && box.top < bottom + MARGIN * 0.8;
      });
    },
    isNearTop: () => scroll.scrollTop < MARGIN,
    isNearEnd: () => scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < MARGIN,
    /** The key of what is where nothing is drawn, for who drags the bar there. Nothing if a message is seen. */
    lost() {
      const { top, bottom } = scroll.getBoundingClientRect();
      const isSeen = drawn().some((node) => {
        const box = node.getBoundingClientRect();
        return !node.classList.contains("stuck") && box.bottom > top && box.top < bottom;
      });
      return isSeen ? undefined : windowing.at(keys, top - messages.getBoundingClientRect().top);
    },
  };
}
