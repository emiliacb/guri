/** Where the two sidebars are: beside the conversation, or in drawers when the page is narrow. The person can hide them. */
import { element } from "./element.js";
import "./sdk.js";

const NARROW = { left: 760, right: 1100 }; // pixels of the page, below which each one is a drawer
const KEPT = "guri.hidden"; // apart from the session, so it is the same the next day
const INSTANT = { response: 0.001 };

/**
 * @param {object} options
 * @param {HTMLElement} options.chat
 * @param {{ left: HTMLElement, right: HTMLElement }} options.nodes
 * @param {{ byKeys: () => boolean, close: () => void, redraw: () => void }} options.on `close` takes the keys from the sidebars
 */
export function createSides({ chat, nodes, on }) {
  const hidden = JSON.parse(localStorage.getItem(KEPT) ?? "{}");

  const sides = Object.fromEntries(Object.entries(nodes).map(([where, node]) => {
    const content = element("ui-drawer-content", "drawer");
    const drawer = element("ui-drawer", "", element("ui-drawer-backdrop", "backdrop"), content);
    const narrow = matchMedia(`(max-width: ${NARROW[where] - 0.02}px)`);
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
    });
    return [where, side];
  }));

  /** There is only one of each, which goes from one place to the other as it is. */
  function put({ where, node, content, drawer, narrow }) {
    if (narrow.matches) content.append(node);
    else {
      drawer.api.close();
      if (where === "left") chat.prepend(node);
      else chat.append(node);
    }
  }
  for (const side of Object.values(sides)) put(side);

  let seen = {}; // the ones beside the conversation
  const empty = {}; // the ones with nothing to show

  const isVisible = ({ where, narrow, open }, focused) => !empty[where] && (focused || (narrow.matches ? open : !hidden[where]));

  return {
    /** Shows one that is not on the screen, or takes it away. */
    toggle(where) {
      const side = sides[where];
      if (side.narrow.matches) side.open = !side.open;
      else {
        hidden[where] = seen[where]; // also one that is only there because it has the keys
        localStorage.setItem(KEPT, JSON.stringify(hidden));
      }
      if (!isVisible(side, false)) on.close();
      on.redraw();
    },
    /** Takes away the drawers. @returns {boolean} whether there was one */
    close() {
      const open = Object.values(sides).filter((side) => side.open);
      for (const side of open) side.open = false;
      return open.length > 0;
    },
    /** @param {Record<string, { focused: () => boolean, isEmpty: () => boolean }>} sidebars the one that has the keys has to be seen */
    update(sidebars) {
      const visible = {};
      for (const [where, sidebar] of Object.entries(sidebars)) empty[where] = sidebar.isEmpty();
      for (const side of Object.values(sides)) {
        const { where, node, drawer, narrow } = side;
        const is = visible[where] = isVisible(side, sidebars[where].focused());
        node.hidden = !narrow.matches && !is;
        chat.classList.toggle(`with-${where}`, !narrow.matches && is);
        if (!narrow.matches || is === drawer.api.isOpen()) continue;
        drawer.physics = on.byKeys() ? INSTANT : undefined;
        drawer.setAttribute("modal", on.byKeys() ? "false" : "trap-focus");
        if (is) drawer.api.open();
        else drawer.api.close();
      }
      return seen = { empty, left: visible.left && !sides.left.narrow.matches, right: visible.right && !sides.right.narrow.matches };
    },
    isVisible: (where, focused) => isVisible(sides[where], focused),
  };
}
