/** What the person does with the parts of the sidebars: carries one, sends it somewhere with a menu, takes that back, and sees where each one is. */
import { CORNER, FLOATING, button, col, dialog, icon, iconButton, row, text } from "./elements.js";

const SAID_MS = 6000;
const LANDS_MS = 600; // what a part that was left takes to be in its place
const SIDES = [["left", "Left"], ["right", "Right"], ["hidden", "Hidden"]];
const IMAGES = { create: "plus", up: "up", down: "down", together: "link", alone: "arrow-right", left: "panel-left", right: "panel-right", hide: "hide", fit: "chevrons-up-down", reset: "reply" };

/** @param {{ parts: () => any, menu: any, redraw: () => void, seen: (side: string) => void, favoriteAt: (side: string, slot: number) => number | null }} options `parts` is what the navigation has of them, and `seen` shows a sidebar that was hidden */
export function createPlaces({ parts, menu, redraw, seen, favoriteAt }) {
  let said; // what was done, with its `undo`
  let timer;
  let hand; // the part that the mouse has
  let from; // the spot where it was, counted with Favorites, which can be there only while something is carried
  let left = -LANDS_MS; // when it was let go
  let count = 0; // how many things the program said of them
  let went; // the last part that a menu sent somewhere, and how many there were, so the program takes it there
  let isOpen = false; // the list of where each one is

  function quiet() {
    clearTimeout(timer);
    said = undefined;
  }

  /** With the favorite that a wiki goes before, which the program says by its number. */
  const spotOf = ({ before, ...spot }) => ({ ...spot, ...(before !== null && { before: favoriteAt(spot.side, before) }) });
  const does = {
    lift(id) {
      hand = id;
      quiet();
      if (menu.isOpen()) menu.act("close");
      parts().take(id);
      from = parts().carried()?.to;
    },
    aim(spot) { if (parts().carried()) parts().aim(spotOf(spot)); },
    place(spot) {
      const isThere = parts().carried();
      if (spot && isThere) {
        parts().aim(spotOf(spot));
        seen(spot.side);
      }
      parts().leave(!spot);
      hand = undefined;
      left = performance.now();
      setTimeout(redraw, LANDS_MS);
    },
    rows: (id, rows) => parts().change({ part: id, rows }),
  };

  function move(id, side) {
    const places = parts().places();
    if (!places[side].flat().includes(id)) parts().put(id, { side, i: places[side].length });
  }

  return {
    /** What the program says of a part, with the number of each thing. Nothing if it is not of one. */
    hear({ act: [name, ...given] = [], n }) {
      if (!Object.hasOwn(does, name)) return false;
      count = n ?? count;
      does[name](...given);
      return true;
    },
    /** For createNavigation(). */
    told(did) {
      clearTimeout(timer);
      said = did;
      if (did.part && did.part !== hand) went = [did.part, (went?.[1] ?? 0) + 1];
      timer = setTimeout(() => {
        quiet();
        redraw();
      }, SAID_MS);
    },
    undo() {
      const { undo } = said ?? {};
      quiet();
      undo?.();
    },
    close: quiet,
    hand: () => hand,
    areMoving: () => Boolean(hand) || performance.now() < left + LANDS_MS,
    /** What the program has to know of them. */
    now: () => ({ n: count, ...(went && { went }), ...(hand && { carried: hand, from }), ...(!hand && parts().carried() && { held: parts().carried().id }) }),
    /** The options of a part, with their icons. */
    imaged: (groups) => groups.map((group) => group.map((option) => ({ ...option, image: option.part ? parts().all().find(({ id }) => id === option.part).icon : IMAGES[option.is] ?? option.image }))),
    toast: () => said && row({ key: "did", pin: [null, 0, 132, 0], center: true, enter: "question" }, row({ key: "said so", h: 38, pl: 14, pr: said.undo ? 6 : 14, gap: 12, maxw: 560, radius: CORNER.large, fill: "raised", border: "line", shadow: FLOATING, role: "status", label: said.text },
      text(said.text, { cut: true, shrink: true }), said.undo && row({ key: "undo", h: 26, px: 8, radius: CORNER.small, hover: "hover", role: "button", label: "Undo", do: ["undo"] }, text("Undo", { weight: 500 })))),
    isOpen: () => isOpen,
    keys: { escape: ["sidebars", "close"] },
    act(what, ...given) {
      if (what === "open") isOpen = true;
      else if (what === "close") isOpen = false;
      else if (what === "reset") parts().resets.run();
      else move(...given);
    },
    tree() {
      const now = parts().places();
      return dialog({ key: "sidebars", w: 420, pad: 8, label: "Sidebars" }, ["sidebars", "close"],
        row({ h: 40, pl: 8, pr: 4, between: true, wide: true }, text("Sidebars", { weight: 600 }), iconButton("x", "Close", ["sidebars", "close"], { size: 16 })),
        parts().all().map(({ id, title, icon: sign }) => row({ key: `where ${id}`, h: 40, pl: 8, pr: 4, gap: 10, wide: true }, icon(sign), text(title, { grow: 1, basis: 0, shrink: true, cut: true }),
          row({ pad: 2, radius: CORNER.medium, fill: "hover" }, SIDES.map(([side, name]) => {
            const isHere = now[side].flat().includes(id);
            return row({ key: `set ${id} ${side}`, h: 26, px: 10, radius: CORNER.small, role: "radio", label: `${title}: ${name}`, checked: isHere, do: ["sidebars", "move", id, side], ...(isHere && { fill: "#ffffff|#3a3732", shadow: [1, 2, 0.05, 0.05] }) }, text(name, { size: 13, color: isHere ? "text" : "quiet" }));
          })))),
        col({ px: 8, pt: 10, pb: 8 }, row({}, button("Put all as at first", ["sidebars", "reset"]))));
    },
  };
}
