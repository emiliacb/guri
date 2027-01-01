/** What moves by itself when something changes, besides what the styles do. What the keys do is there at once, and so is what is only drawn again. */
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const style = getComputedStyle(document.documentElement);

/** Puts a node that moves at once where it belongs. */
export function rest(node) {
  node.moving?.cancel();
  node.moving = undefined;
  node.style.zIndex = "";
}

/**
 * Moves a node, from where it is seen now if it was already moving.
 * @param {any} node
 * @param {Keyframe} from where it begins when it was still
 * @param {Keyframe} to
 * @param {{ duration?: number, easing?: string, done?: () => void }} [how] `done` is only called if nothing else moves it before
 */
function move(node, from, to, { duration = 150, easing = style.getPropertyValue("--ease-out"), done } = {}) {
  const { transform, opacity } = node.moving ? getComputedStyle(node) : {};
  const now = node.moving ? { transform, opacity } : from;
  rest(node);
  const moving = node.moving = node.animate([{ transform: "none", opacity: 1, ...now }, { transform: "none", opacity: 1, ...to }], { duration, easing, fill: "forwards" });
  moving.onfinish = () => {
    done?.();
    rest(node);
  };
}

/**
 * Takes where some nodes are seen before something is drawn, and says how to send them from there to where they are after it. A new one comes from a bit higher.
 * @param {Map<any, any>} known the nodes by their key
 * @param {number} [duration]
 * @returns {(now: Map<any, any>) => void}
 */
export function glide(known, duration) {
  if (document.documentElement.dataset.by === "keys") return (now) => now.forEach(rest);
  const seen = new Map([...known].map(([key, node]) => [key, { ...place(node), opacity: node.moving ? getComputedStyle(node).opacity : 1 }]));
  return (now) => {
    now.forEach(rest);
    const all = [...now].map(([key, node]) => ({ node, was: seen.get(key), is: place(node) })); // all of them before the first one moves
    for (const { node, was, is } of all) {
      const [x, y] = was ? [was.x - is.x, was.y - is.y] : [0, -6];
      const from = { opacity: was?.opacity ?? 0, ...(!calm.matches && { transform: `translate(${x}px, ${y}px)` }) };
      if (from.opacity < 1 || (!calm.matches && (x || y))) move(node, from, {}, { duration });
      if (was && x) node.style.zIndex = "1"; // it goes over the other columns
    }
  };
}
const place = (node) => {
  const { x, y } = node.getBoundingClientRect();
  return { x, y };
};

/** Whether the person asked for less motion. */
export const isCalm = () => calm.matches;

const SIDE = 200; // milliseconds

/** A sidebar comes from its edge or goes back to it. */
export function slide(node, side, comes, done) {
  const [away, how] = calm.matches ? [{ opacity: 0 }, { easing: "linear" }] : [{ transform: `translateX(calc(${side === "left" ? -1 : 1} * (100% + 8px)))` }, { duration: SIDE }];
  move(node, comes ? away : {}, comes ? {} : away, { ...how, done });
}

/** What opens over the text grows from its button, and closes sooner than it opens. */
export function pop(node, comes, done) {
  const away = { opacity: 0, ...(!calm.matches && { transform: "scale(0.97)" }) };
  move(node, comes ? away : {}, comes ? {} : away, { duration: comes ? 150 : 110, done });
}

/**
 * Takes where some nodes are seen across the page, before a sidebar changes the width between the two, and says how to send them from
 * there to where they are after it, at the pace of the sidebar. The page is laid out once, so nothing is wrapped again while it moves.
 * @param {HTMLElement[]} nodes
 * @param {"left" | "bottom"} [edge] their bottom, before the keyboard of a phone changes the height
 * @returns {() => void}
 */
export function shift(nodes, edge = "left") {
  const seen = nodes.map((node) => node.getBoundingClientRect()[edge]);
  return () => {
    nodes.forEach(rest);
    const by = nodes.map((node, i) => seen[i] - node.getBoundingClientRect()[edge]); // all of them before the first one moves
    nodes.forEach((node, i) => { if (by[i]) move(node, { transform: `translate${edge === "left" ? "X" : "Y"}(${by[i]}px)` }, {}, { duration: SIDE }); });
  };
}
