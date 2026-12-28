/** Where the person writes: the place that it goes to, the field with its buttons, and the row under it. */
import { NOWHERE } from "guri/ui";
import { CORNER, FLOATING, arrow, button, choiceNode, col, dot, icon, iconButton, part, quoteNode, row, text } from "./elements.js";
import { WORDS } from "./thread.js";

/** The commands and the names that fit what is written. */
function wordsNode(app, { items, chosen }) {
  return col({ key: "words", pin: [null, 0, 4, 0], maxh: 322, scroll: "y", pad: 6, radius: CORNER.large, fill: "raised", border: "line", shadow: FLOATING, role: "list", label: "What fits" },
    items.map((item, i) => choiceNode(app, item, i, i === chosen)));
}

const MARKS = { failed: "bad", starting: "accent", waking: "accent" };

/** One of what is chosen over the field, which says what it has now. */
const chooser = ({ value, mark, color = "text", weight = 500, opens = true, ...props }) => row({ h: 24, gap: 4, px: 8, radius: CORNER.small, hover: "hover", sinks: true, role: "button", ...props },
  mark, text(value, { size: 13, weight, color, cut: true, shrink: true }), opens && arrow(false, { size: 13 }));

/** The button of the computer, apart from the rest because its words count the seconds while one starts. */
export function machineTree(app) {
  const computer = app.computer();
  if (!computer) return undefined;
  const { host, value, says, mark } = computer;
  const color = host?.missing && "bad";
  return chooser({ key: "host", label: says.join(". "), help: says.join("\n"), do: ["host"], value, opens: Boolean(host), ...(color && { color }),
    mark: [icon("computer", { size: 14, ...(color && { color }) }), mark && dot(MARKS[mark] ?? "quiet", { pin: [4, null, null, 18], w: 6, h: 6, radius: 3 })] });
}

/**
 * @param {any} app
 * @param {{ written: string, words?: any, waiting: any[], far: boolean, hint?: string, quoted?: any, over?: any, ways?: { text: string }[], away: boolean, wide: number }} how `far` when the end of the conversation is not seen, `quoted` the message that is answered, `over` what goes over the field, `ways` what the keys do with what they chose, `away` when a sidebar has them, and how `wide` it can be, `tall` on the home
 */
export function composerTree(app, { written, words, waiting, far, hint, quoted, over, ways = [], away, wide, tall }) {
  const { state } = app;
  const name = app.titleOf(state.channel ?? state.to);
  const work = app.work(state.channel);
  const stops = !written.trim() && Boolean(work);
  const waits = Boolean(written.trim() && work && (app.placeName(state.channel).startsWith("@") || written.toLowerCase().includes(`@${work.bot}`)));
  const label = stops ? waiting.length ? "Stop, and send what waits" : "Stop what the agent is doing" : "Send";
  const off = !stops && !written.trim();
  const add = iconButton("plus", "Add", ["add"], { key: "add" });
  const input = { t: "field", key: "draft", away, long: true, wide: true, minh: tall ? 46 : 22.5, maxh: 304 /* as HIGHEST in ui.rs */, size: 15, color: "text", label: "Message", submit: ["send"], hint: hint ?? `Message ${name}` };
  const send = row({ key: "send", w: 32, h: 32, radius: CORNER.small, center: true, sinks: !off, role: "button", label, ...(stops && waiting.length > 0 && { help: "Send now", helpkeys: ["Esc"] }), fill: off ? "selected" : stops ? "text" : "accent", off, do: stops ? ["stop"] : ["send"] },
    icon(stops ? "stop" : "arrow-up", { size: 17, color: off ? "quiet" : stops ? "back" : "onaccent" }));
  return col({ wide: true, middle: true, px: 20, pt: 6, pb: 12, drop: ["attach"] },
    far && row({ pin: [-42, null, null, null], wide: true, center: true }, button("Latest messages", ["end"], "", { radius: 16, round: true })),
    col({ maxw: wide, wide: true },
      over && col({ wide: true, pb: 6 }, over),
      // What is chosen for the next message has a box of its own that goes behind the field, so the field keeps its corners.
      col({ h: 32, wide: true }, col({ pin: [0, 0, -14, 0], radius: [CORNER.large, CORNER.large, 0, 0], border: "line", fill: "side" }),
        // The name and the + begin to be seen in the same line, 16 from the border of the field.
        row({ pin: [1, 8, null, 8], h: 31, gap: 2 }, chooser({ key: "place", label: "Go to another place, or create one", do: ["seek", undefined, "place"], shrink: true, value: name || NOWHERE, ...(!name && { color: "quiet", weight: 400 }) }),
          app.computer() && part("machines"),
          col({ grow: 1, basis: 0 }),
          waits && text("Waits until the work ends", { size: 12, color: "quiet" }),
          ways.length > 0 && text(ways.map((way) => way.text).join(" · "), { size: 12, color: "quiet", cut: true, shrink: true, keyed: true }))),
      col({ wide: true }, col({ key: "box", wide: true, radius: CORNER.large, border: "strong", focused: "focus", except: "draft", fill: "raised", shadow: [1, 3, 0.06, 0.06], pad: 1 }, col({ pin: [0, 0, 0, 0], radius: CORNER.large, border: "focus", with: "draft" }),
        quoted && row({ wide: true, gap: 4, pl: WORDS - 1, pr: 8, pt: 8 }, quoteNode(quoted, { grow: 1, basis: 0 }), iconButton("x", "Do not quote it", ["unquote"], { size: 14, w: 26, h: 26 })),
        // On the home it is taller: what is written has all the width, from where the name begins, and the buttons go below it.
        tall ? [col({ wide: true, pl: 15, pr: 6, pt: 12 }, input), row({ wide: true, px: 7, pb: 7 }, add, col({ grow: 1, basis: 0 }), send)]
          : row({ wide: true, middle: false },
            col({ w: WORDS - 1, end: true, pl: 7, pb: 9 }, add),
            col({ grow: 1, basis: 0, shrink: true, pr: 6, py: 11.75 }, input),
            col({ end: true, pr: 7, pb: 7 }, send))), words && col({ pin: [0, 0, null, 0] }, wordsNode(app, words)))));
}
