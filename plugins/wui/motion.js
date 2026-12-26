/** What moves by itself when something changes, besides what the styles do. What the keys do is there at once, and so is what is only drawn again. */
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const style = getComputedStyle(document.documentElement);

/** Puts a node that moves at once where it belongs. */
export function rest(node) {
  node.moving?.cancel();
  node.moving = undefined;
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

/** A sidebar comes from its edge or goes back to it. With less motion it fades. */
export function slide(node, side, comes, done) {
  const [away, how] = calm.matches ? [{ opacity: 0 }, { easing: "linear" }] : [{ transform: `translateX(${side === "left" ? "-100%" : "100%"})` }, { duration: 200 }];
  move(node, comes ? away : {}, comes ? {} : away, { ...how, done });
}
