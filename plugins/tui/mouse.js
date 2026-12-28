/** What the mouse does: it runs what is under it, selects, takes rows and cards, and moves the edge of a sidebar and of the column. */
import { hitAt } from "./hits.js";

const WHEEL_ROWS = 3;
const DOUBLE_MS = 500; // between two clicks

/**
 * @param {{ selection: any, drag: any, navigation: any, redraw: () => void, widenTo: (where: string, wanted: number) => void, save: (changes: any) => void, asked: any,
 *   scroll: (rows: number) => void, screen: () => any, width: () => number, before: (where: string) => number, inSettings: () => boolean, small: () => any, leave: () => void }} options `screen` is the last one that was drawn, `asked` the widths of the sidebars and of the column, and `before` how many columns are at the left of what has that edge
 */
export function createMouse({ selection, drag, navigation, redraw, widenTo, save, asked, scroll, screen, width, before, inSettings, small, leave }) {
  let pressed; // what the mouse is on, until it lets it go
  let ends = false; // whether the other button only ended a drag, so letting it go opens nothing
  let edge; // the sidebar whose edge the mouse has
  let still = 0; // when an edge was let go without moving it
  let tall; // the part whose end the mouse has
  let from = 0; // the row where the button went down

  const isOnSide = ({ row, column }) => screen().sides.some(({ column: from, width: breadth, rows }) => row < rows.length && column >= from - 1 && column < from - 1 + breadth);

  /** The edge of a sidebar goes with the mouse, and two clicks on it give back the first width. */
  function pull(column, released) {
    if (widenTo(edge, edge === "right" ? width() - column : column + 1 - before(edge))) still = -Infinity;
    if (released) {
      if (Date.now() - still < DOUBLE_MS) asked[edge] = undefined;
      still = still < 0 ? 0 : Date.now();
      edge = undefined;
      save({ widths: asked });
    }
    redraw();
  }

  /** Ends what is dragged. What the button does until it is let go is for nothing. @returns {boolean} whether there was something */
  function cancel() {
    if (!drag.cancel()) return false;
    pressed = { run() {} };
    tall = undefined;
    return true;
  }

  return {
    cancel,
    /** The left button does what is under it, or leaves the keys for the text. A drag selects. */
    mouse(button, column, row, released) {
      const shown = screen();
      const at = { row: Math.max(0, Math.min(row - 1, shown.rows.length - 1)), column: column - 1 };
      if (edge && (button === 32 || released)) return pull(at.column, released);
      const isDown = (button === 0 || button === 2) && !released;
      if (isDown && navigation.parts.carried() && !drag.part() && !hitAt(shown.hits, at, "run")?.keeps) navigation.close();
      if (button === 2 && cancel()) ends = true;
      else if (button === 2 && released) {
        if (!ends) hitAt(shown.hits, at, "menu")?.menu();
        ends = false;
      }
      const point = { row: at.row, column: Math.max(0, at.column - shown.left) };
      if (button === 0 && !released) {
        pressed = hitAt(shown.hits, at, "run");
        tall = hitAt(shown.hits, at, "tall")?.tall;
        from = at.row;
        edge = hitAt(shown.hits, at, "edge")?.edge;
        if (small() && !pressed?.keeps) leave();
        if (!isOnSide(at) && !pressed?.drag) selection.begin(point);
      } else if (selection.isDragged() && (button === 32 || released)) {
        selection.move(point);
      } else if (pressed?.drag && button === 32) {
        drag.move(pressed.drag, hitAt(shown.hits, at, "drag")?.drag, hitAt(shown.hits, at, "over")?.over);
      } else if (tall && button === 32) drag.pull(tall, at.row - from);
      if (button === 0 && released) {
        const moved = selection.end(screen());
        if (drag.drop()) pressed = undefined;
        else if (!moved && pressed) pressed.run();
        else if (!moved && (!isOnSide(at) || navigation.drawer().items.length)) navigation.close();
        pressed = tall = undefined;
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
