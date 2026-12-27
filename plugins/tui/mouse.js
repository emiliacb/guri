/** What the mouse does: it runs what is under it, selects, takes rows and cards, and moves the edge of a sidebar. */
import { hitAt } from "./hits.js";

const WHEEL_ROWS = 3;
const DOUBLE_MS = 500; // between two clicks

/**
 * @param {{ selection: any, drag: any, navigation: any, redraw: () => void, widenTo: (where: string, wanted: number) => void, save: (changes: any) => void, asked: any,
 *   scroll: (rows: number) => void, screen: () => any, width: () => number, inSettings: () => boolean, small: () => any, leave: () => void }} options `screen` is the last one that was drawn, and `asked` the widths of the sidebars
 */
export function createMouse({ selection, drag, navigation, redraw, widenTo, save, asked, scroll, screen, width, inSettings, small, leave }) {
  let pressed; // what the mouse is on, until it lets it go
  let ends = false; // whether the other button only ended a drag, so letting it go opens nothing
  let edge; // the sidebar whose edge the mouse has
  let still = 0; // when an edge was let go without moving it

  const isOnSide = ({ row, column }) => screen().sides.some(({ column: from, width: breadth, rows }) => row < rows.length && column >= from - 1 && column < from - 1 + breadth);

  /** The edge of a sidebar goes with the mouse, and two clicks on it give back the first width. */
  function pull(column, released) {
    if (widenTo(edge, edge === "left" ? column + 1 : width() - column)) still = -Infinity;
    if (released) {
      if (Date.now() - still < DOUBLE_MS) asked[edge] = undefined;
      still = still < 0 ? 0 : Date.now();
      edge = undefined;
      save({ widths: asked });
    }
    redraw();
  }

  return {
    /** The left button does what is under it, or leaves the keys for the text. A drag selects. */
    mouse(button, column, row, released) {
      const shown = screen();
      const at = { row: Math.max(0, Math.min(row - 1, shown.rows.length - 1)), column: column - 1 };
      if (edge && (button === 32 || released)) return pull(at.column, released);
      if (button === 2 && drag.cancel()) {
        pressed = undefined;
        ends = true;
      } else if (button === 2 && released) {
        if (!ends) hitAt(shown.hits, at, "menu")?.menu();
        ends = false;
      }
      const point = { row: at.row, column: Math.max(0, at.column - shown.left) };
      if (button === 0 && !released) {
        pressed = hitAt(shown.hits, at, "run");
        edge = hitAt(shown.hits, at, "edge")?.edge;
        if (small() && !pressed?.keeps) leave();
        if (!isOnSide(at) && !pressed?.drag) selection.begin(point);
      } else if (selection.isDragged() && (button === 32 || released)) {
        selection.move(point);
      } else if (pressed?.drag && button === 32) {
        drag.move(pressed.drag, hitAt(shown.hits, at, "drag")?.drag, Boolean(hitAt(shown.hits, at, "pins")));
      }
      if (button === 0 && released) {
        const moved = selection.end(screen());
        if (drag.drop()) pressed = undefined;
        else if (!moved && pressed) pressed.run();
        else if (!moved && (!isOnSide(at) || navigation.drawer().items.length)) navigation.close();
        pressed = undefined;
      }
      redraw();
    },
    /** The wheel is for what is under it. */
    wheel(step, column, row) {
      const hit = inSettings() ? undefined : hitAt(screen().hits, { row: row - 1, column: column - 1 }, "wheel");
      if (!hit) return scroll(-step * WHEEL_ROWS);
      hit.wheel(step);
      redraw();
    },
  };
}
