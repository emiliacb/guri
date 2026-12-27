/** The small field that takes the place of a name, to write another one there. */
import { CORNER, row } from "./elements.js";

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
      if (!name || !mine || mine.sent) return;
      mine.sent = true;
      const done = name === mine.start || await mine.save(name);
      mine.sent = false;
      if (done && asked === mine) naming.leave();
      redraw();
    },
    /** The field, in the place that asked for it. */
    at: (place) => asked?.at === place && smallField(FIELD, asked, ["naming", "finish"], ["naming", "leave"]),
  };
  return naming;
}
