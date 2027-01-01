/** Where the two sidebars are: beside the conversation, or in drawers when the page is narrow. The person can hide them. On a phone without a conversation the left one is on the page, below the field. */
import { createEdges } from "./edges.js";
import { element } from "./element.js";
import { isNew } from "./keep.js";
import { isCalm, rest, shift, slide } from "./motion.js";
import { ON_ITS_SIDE } from "./phone.js";
import { createReach } from "./reach.js";
import "./sdk.js";

const NARROW = { left: 760, right: 1100 }; // pixels of the page, below which each one is a drawer
const EDGE = 24; // pixels at each side of the screen, where the gestures of the phone begin
const upright = matchMedia("(pointer: coarse) and (max-width: 559.98px)"); // without its height, which the keyboard changes
const KEPT = "guri.hidden"; // apart from the session, so it is the same the next day
const INSTANT = { response: 0.001 };
const BETWEEN = "#header, #goal, .corner, #beside, #center, .column, footer"; // what is between the sidebars, whose content moves when one comes or goes
const boxesIn = (node) => [...node.children].flatMap((child) => getComputedStyle(child).display === "contents" ? boxesIn(child) : child);

/** The drawers leave room for the keyboard, which the library measures when the screen changes. Then the sidebars are still beside the conversation, so the page is wider than a phone and that is wrong until it looks again. */
const measure = () => { visualViewport.dispatchEvent(new Event("resize")); };

/**
 * @param {object} options
 * @param {HTMLElement} options.chat
 * @param {{ left: HTMLElement, right: HTMLElement }} options.nodes
 * @param {{ byKeys: () => boolean, close: () => void, redraw: () => void, drawer: () => void, isHome: () => boolean, column: () => boolean | undefined }} options.on `close` takes the keys from the sidebars, `column` says whether the one of the center is beside it, and `drawer` draws at once one that a part opened
 */
export function createSides({ chat, nodes, on }) {
  const hidden = JSON.parse(localStorage.getItem(KEPT) ?? "{}");
  const conversation = chat.querySelector("#conversation");

  const sides = Object.fromEntries(Object.entries(nodes).map(([where, node]) => {
    const content = element("ui-drawer-content", "drawer");
    const drawer = element("ui-drawer", "", element("ui-drawer-backdrop", "backdrop"), content);
    const narrow = matchMedia(`(max-width: ${NARROW[where] - 0.02}px), ${ON_ITS_SIDE}`);
    const side = { where, node, content, drawer, narrow, open: false };

    drawer.setAttribute("side", where);
    content.setAttribute("keep-mounted", "");
    content.setAttribute("initial-focus", "none"); // the field keeps the keys, and a phone does not open its keyboard
    content.setAttribute("final-focus", "none");
    content.ariaLabel = node.ariaLabel;
    drawer.addEventListener("openchange", ({ detail }) => {
      if (detail.value || detail.reason === "imperative") return;
      side.open = false;
      on.close();
      on.redraw();
    });
    document.body.append(drawer);
    narrow.addEventListener("change", () => {
      put(side);
      on.redraw();
      requestAnimationFrame(() => requestAnimationFrame(measure));
    });
    return [where, side];
  }));

  function stop({ node }) {
    rest(node);
    node.classList.remove("leaving", "coming");
    node.inert = false;
  }

  /** Beside the conversation, which is at once as wide as it will be, one that leaves goes over it, and one that comes goes over its background. */
  function go({ where, node }, comes) {
    slide(node, where, comes, () => { // before the class, which changes what the percentages are of
      node.hidden = !comes;
      node.classList.remove("leaving", "coming");
    });
    node.classList.toggle("leaving", !comes);
    node.classList.toggle("coming", comes);
    node.inert = !comes;
  }

  /** Whether one is on the page of the start. */
  const isLaid = ({ where, isEmpty }) => where === "left" && !isEmpty && upright.matches && on.isHome();

  /** There is only one of each, which goes from one place to the other as it is. */
  function put(side) {
    const { where, node, content, drawer, narrow } = side;
    stop(side);
    side.laid = isLaid(side);
    if (side.laid) {
      side.open = false;
      drawer.api.close();
      conversation.append(node);
    } else if (narrow.matches) content.append(node);
    else {
      drawer.api.close();
      if (where === "left") chat.prepend(node);
      else chat.append(node);
    }
  }
  for (const side of Object.values(sides)) put(side);
  const edges = createEdges({ chat, nodes: { ...nodes, column: conversation }, take: (where) => { if (sides[where]) stop(sides[where]); }, redraw: on.redraw });

  const goesSideways = (node) => node !== conversation && (node.matches("input, textarea, #field") || (node.scrollWidth > node.clientWidth && /auto|scroll/.test(getComputedStyle(node).overflowX)) || goesSideways(node.parentElement));
  let from; // where a finger began, while it can still take out a sidebar
  let finger; // the one that is taking it out

  conversation.addEventListener("touchstart", ({ touches: [{ clientX: x, clientY: y }, second], target }) => {
    from = !second && visualViewport.scale <= 1.01 && x > EDGE && x < innerWidth - EDGE && !goesSideways(target) ? { x, y } : undefined;
  }, { passive: true });
  conversation.addEventListener("touchmove", ({ touches: [touch] }) => {
    if (!from) return;
    const [x, y] = [touch.clientX - from.x, touch.clientY - from.y];
    if (Math.hypot(x, y) < 10) return;
    from = undefined;
    const side = sides[x > 0 ? "left" : "right"];
    if (Math.abs(x) < Math.abs(y) || !getSelection().isCollapsed || !side.narrow.matches || side.laid) return;
    side.open = true;
    finger = touch;
    on.redraw();
  }, { passive: true });
  for (const end of ["touchend", "touchcancel"]) conversation.addEventListener(end, () => { finger = undefined; });

  let seen = {}; // the ones beside the conversation
  const between = () => [...[...chat.querySelectorAll(BETWEEN)].flatMap(boxesIn), ...chat.querySelectorAll("#thread, #latest")].filter((node) => node.checkVisibility());

  let drawn; // the sidebars of the last update()

  const isVisible = ({ where, narrow, open, laid }, focused, isEmpty) => focused || laid || (narrow.matches ? open : !hidden[where] && !isEmpty);
  const wideOf = (where) => (sides[where].narrow.matches && nodes[where].offsetWidth) || parseFloat(chat.style.getPropertyValue(`--${where}`)); // beside the conversation it is not measured, because each frame asks
  const reach = createReach({ nodes, wideOf, settled: () => api.update(drawn) });
  let held; // the sidebars that were there when a part was taken, which stay until it is left

  function show(where) {
    if (!hidden[where]) return;
    hidden[where] = false;
    localStorage.setItem(KEPT, JSON.stringify(hidden));
  }

  const api = {
    /** Shows one that is not on the screen, or takes it away. */
    toggle(where) {
      const side = sides[where];
      if (side.laid) return;
      if (side.narrow.matches) side.open = !side.open;
      else {
        side.goes = !on.byKeys() && !isCalm();
        hidden[where] = seen[where]; // also one that is only there because it has the keys
        localStorage.setItem(KEPT, JSON.stringify(hidden));
      }
      if (!isVisible(side, false)) on.close();
      on.redraw();
    },
    widen: edges.widen,
    wideOf, step: reach.step, areStill: reach.areStill,
    isDrawer: (where) => sides[where].narrow.matches,
    /** One that has nothing, or is hidden, comes out when a part is carried near it. @param {{ x: number, side: string }} hand the `side` is the one where it would go */
    carry({ x, side: to }) {
      held ??= Object.values(sides).filter(({ is }) => is).map(({ where }) => where);
      reach.hold(true);
      for (const side of Object.values(sides)) {
        const { where, narrow } = side;
        if (!narrow.matches) reach.go(where, { isOut: Boolean(side.is), isWanted: to === where || held.includes(where), away: where === "left" ? x : innerWidth - x });
        else if (!side.laid && side.open !== (to === where)) {
          side.open = to === where;
          on.drawer();
        }
      }
    },
    /** The part was left in a sidebar, which stays there. */
    leave(to) {
      held = undefined;
      reach.hold(false);
      if (!sides[to].narrow.matches) show(to);
      const goes = [];
      for (const side of Object.values(sides)) if (!side.narrow.matches) {
        const isWanted = !hidden[side.where] && (to === side.where || !drawn[side.where].isEmpty());
        reach.go(side.where, { isOut: Boolean(side.is), isWanted, away: Infinity });
        if (Boolean(side.is) !== isWanted) goes.push([side, isWanted]);
      }
      if (!goes.length) return;
      const follow = isCalm() ? undefined : shift(between());
      for (const [side, isWanted] of goes) side.is = isWanted;
      api.update(drawn); // the conversation has its new width now, once
      follow?.();
    },
    /** Takes away the drawers. @returns {boolean} whether there was one */
    close() {
      const open = Object.values(sides).filter((side) => side.open);
      for (const side of open) side.open = false;
      return open.length > 0;
    },
    /**
     * @param {Record<string, { focused: () => boolean, asks: () => boolean, isEmpty: () => boolean }>} sidebars the one that has the keys, or a field, has to be seen
     */
    update(sidebars) {
      const visible = {};
      drawn = sidebars;
      for (const side of Object.values(sides)) { // the last part left it, or the first one came
        const isEmpty = sidebars[side.where].isEmpty();
        if (side.isEmpty !== undefined && side.isEmpty !== isEmpty && !on.byKeys() && !isCalm()) side.goes = true;
        side.isEmpty = isEmpty;
        if (Boolean(side.laid) !== isLaid(side)) put(side);
      }
      const goes = Object.values(sides).some((side) => side.goes && !side.narrow.matches && !reach.has(side.where));
      const follow = goes ? shift(between()) : undefined;
      for (const side of Object.values(sides)) {
        const { where, node, content, drawer, narrow } = side;
        const is = visible[where] = reach.has(where) ? side.is : isVisible(side, sidebars[where].focused() || sidebars[where].asks(), side.isEmpty);
        if (!narrow.matches && is !== side.is) (side.goes ? go : stop)(side, is);
        [side.is, side.goes] = [is, false];
        node.hidden = !narrow.matches && !is && !reach.has(where) && !node.classList.contains("leaving");
        chat.classList.toggle(`with-${where}`, !narrow.matches && is);
        if (!narrow.matches || side.laid || is === drawer.api.isOpen()) continue;
        drawer.physics = on.byKeys() ? INSTANT : undefined;
        drawer.setAttribute("modal", on.byKeys() ? "false" : "trap-focus");
        if (is) drawer.api.open();
        else drawer.api.close();
        if (is && finger) content.dispatchEvent(Object.assign(new Event("touchstart", { bubbles: true }), { touches: [finger], changedTouches: [finger] })); // as if it had begun on the drawer, which then follows it
        finger = undefined;
      }
      seen = { left: visible.left && !sides.left.narrow.matches, right: visible.right && !sides.right.narrow.matches };
      edges.follow({ ...seen, column: on.column() });
      follow?.();
      if (isNew(chat, "sides", Object.values(sides).map(({ where, narrow }) => [visible[where], narrow.matches]))) on.redraw(); // what they have was drawn before they had this width
      return seen;
    },
    isVisible: (where, focused) => reach.has(where) || isVisible(sides[where], focused, false),
  };
  return api;
}
