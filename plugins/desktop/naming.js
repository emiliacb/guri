/** The small field that takes the place of a name, to write another one there. */
import { CORNER, col, row, text } from "./elements.js";

const FIELD = "small name";

export const smallField = (key, { start, hint }, submit, leave) => row({ h: 28, px: 9, wide: true, radius: CORNER.small, border: "accent", fill: "raised", key: `box of ${key}` },
  { t: "field", key, value: start, picked: !start.endsWith("/"), hint, label: hint, color: "text", line: 17, pt: 1, submit, keys: { escape: leave }, wide: true });

/**
 * A name that only this window asks for, one at a time. What asks for it has `save`, which says whether it was done.
 * @param {{ window: any, redraw: () => void, focus: (key: string) => void }} options
 */
export function createNaming({ window, redraw, focus }) {
  let asked;

  const naming = {
    isOpen: () => Boolean(asked),
    /** @param {{ at: string, start: string, hint: string, save: (name: string) => Promise<any> }} what `at` is the place where it goes */
    ask(what) {
      asked = what;
      window.forget(FIELD);
      window.write(FIELD, what.start);
      focus(FIELD);
      redraw();
    },
    leave() {
      if (asked) focus("draft");
      asked = undefined;
    },
    async finish() {
      const mine = asked;
      const name = window.field(FIELD).text.trim();
      if (!mine || mine.sent) return;
      if (!name) return void naming.leave();
      mine.sent = true;
      const done = name === mine.start || await mine.save(name);
      mine.sent = false;
      if (done && asked === mine) naming.leave();
      redraw();
    },
    /** The field, in the place that asked for it, as wide as what is written in it. Its letters are the ones of the name that it takes the place of. */
    at(place, look = { size: 15, weight: 600 }, line = 22.5, box = { h: line + 9.5, px: 6, radius: CORNER.medium, fill: "raised", border: "accent" }) {
      if (asked?.at !== place) return false;
      return row({ key: "name box", minw: 48, ...box }, col({ shrink: true },
        text(window.field(FIELD).text, { ...look, color: "#00000000", pr: 2, ...(!box.px && { line }) }),
        col({ pin: [0, 0, 0, 0] }, { t: "field", key: FIELD, value: asked.start, picked: true, label: asked.hint, color: "text", line, ...look, submit: ["naming", "finish"], blur: ["naming", "finish"], keys: { escape: ["naming", "leave"] }, wide: true })));
    },
  };
  return naming;
}
