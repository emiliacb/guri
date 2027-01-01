/** Where the person writes: the place that it goes to, the field with its buttons, and the row under it. */
import { NOWHERE, signedOf } from "guri/ui";
import { CORNER, FLOATING, LOW, arrow, avatar, button, choiceNode, col, dot, icon, iconButton, part, pictured, quoteNode, row, text } from "./elements.js";
import { WORDS } from "./thread.js";

/** The commands and the names that fit what is written. */
function wordsNode(app, { items, chosen }) {
  return col({ key: "words", pin: [null, 0, 4, 0], maxh: 322, scroll: "y", pad: 6, radius: CORNER.large, fill: "floating", border: "line", shadow: FLOATING, role: "list", label: "What fits" },
    items.map((item, i) => choiceNode(app, item, i, i === chosen)));
}

const MARKS = { failed: "bad", starting: "accent", waking: "accent" };

const START = 18; // from the border of the field to what is drawn of the +
const INSIDE = CORNER.large - 8; // the corner of what is 8 inside of the field, so both are as far along the curve
const PARTS = { place: 0.6, host: 0.4 }; // of the bar, at most
/** How wide the value of a chooser can be in a bar: all of it but its icon, its arrow and the spaces around them. */
const roomOf = (over, bar) => Math.floor((bar - 16) * PARTS[over]) - 55;
/** What keeps the room of the name while it is written, so the field that goes over it is as wide. A space at the end would take none. */
export const roomNode = ({ over, hint }, written, bar, props) => text((written || (over === "place" ? NOWHERE : hint)).replaceAll(" ", "\xa0"), { size: 13, weight: written ? 500 : 400, color: "text/0", cut: true, maxw: roomOf(over, bar), ...props });

/** One of what is chosen over the field, which says what it has now. While it is written finder.js draws the field over its name. */
const chooser = ({ key, value, mark, color = "read", weight = 500, opens = true, most, ...props }, { small, written, bar }) => {
  const isOpen = small?.over === key;
  const named = { key: `value of ${key}`, shrink: true };
  return row({ key, h: 24, gap: 4, px: 10, radius: CORNER.small, hover: "hover", group: true, sinks: true, role: "button", ...(opens && { expanded: isOpen }), ...(isOpen && { fill: "hover" }), ...props },
    mark, isOpen ? roomNode(small, written, bar, named) : text(value, { size: 13, weight, color, cut: true, maxw: most ?? roomOf(key, bar), ...(color === "read" && { lit: "text" }), ...named }), opens && arrow(isOpen, { size: 13 }));
};

/** The button of the place, apart from the rest because it changes with each letter that is written in it. @param {{ small?: any, written: string, bar: number }} how the small field that is open, what it has, and how wide the bar is */
export function placeTree(app, how) {
  const { name, face, picture, icon: own } = signedOf(app, app.state.channel ?? app.state.to);
  return chooser({ key: "place", label: "Go to another place, or create one", do: ["seek", undefined, "place"], shrink: true, value: name || NOWHERE, ...(!name && { color: "quiet", weight: 400 }),
    mark: own ? pictured(picture, icon(own, { size: 14 }), 14) : avatar(app, face, 14) }, how);
}

/** The button of the `computer`, apart too because its words count the seconds while one starts. */
export function machineTree(computer, how) {
  if (!computer) return undefined;
  const { host, value, says, mark, settings } = computer;
  const color = host?.missing && "bad";
  return chooser({ key: "host", label: says.join(". "), help: says.join("\n"), do: ["host"], value, opens: Boolean(host) && !settings, ...(settings && { most: how.bar - 120 }), ...(color && { color }),
    mark: [icon("computer", { size: 14, ...(color && { color }) }), mark && dot(MARKS[mark] ?? "quiet", { pin: [4, null, null, 20], w: 6, h: 6, radius: 3 })] }, how);
}

/** What the voice does, and how to undo what the model corrected. On the home it goes below the field, or the button would move while it is pressed. */
const voiceNode = ({ text: says, back }, tall) => row({ key: "what the voice does", wide: true, minh: 26, gap: 10, pl: tall ? START : WORDS, ...(tall ? { pt: 6 } : { pt: 6, pb: 8 }) },
  text(says, { size: 13, color: "quiet", role: "status", label: says }), back && button("Bring back what was heard", ["what was heard"], "", { small: true }));

/**
 * @param {any} app
 * @param {{ computer?: any, written: string, words?: any, waiting: any[], far: boolean, hint?: string, quoted?: any, over?: any, dictation: any, ways?: { text: string }[], away: boolean, wide: number }} how `far` when the end of the conversation is not seen, `quoted` the message that is answered, `over` what goes over the field, `ways` what the keys do with what they chose, `away` when a sidebar has them, and how `wide` it can be, `tall` on the home
 */
export function composerTree(app, { computer, written, words, waiting, far, hint, quoted, over, dictation, ways = [], away, wide, tall }) {
  const { state } = app;
  const name = app.titleOf(state.channel ?? state.to);
  const work = app.work(state.channel);
  const stops = !written.trim() && Boolean(work);
  const waits = Boolean(written.trim() && work && (app.placeName(state.channel).startsWith("@") || written.toLowerCase().includes(`@${work.bot}`)));
  const label = stops ? waiting.length ? "Stop, and send what waits" : "Stop what the agent is doing" : "Send";
  const off = !stops && !written.trim();
  const add = iconButton("plus", "Add", ["add"], { key: "add", w: 32, h: 32, radius: INSIDE });
  const [isOn, line] = [dictation.isOn(), dictation.line()];
  const voice = line && voiceNode(line, tall);
  const microphone = (isOn || dictation.can()) && iconButton("microphone", "Write by voice", ["voice"], { key: "voice", w: 32, h: 32, radius: INSIDE, checked: isOn, ...(isOn && { fill: "selected", color: "accent", help: "Stop listening" }) });
  const input = { t: "field", key: "draft", away, long: true, wide: true, minh: tall ? 46 : 22.5, maxh: 304 /* as HIGHEST in ui.rs */, size: 15, color: "text", label: "Message", submit: ["send"], hint: hint ?? `Message ${name}` };
  const send = row({ key: "send", w: 32, h: 32, radius: INSIDE, center: true, sinks: !off, role: "button", label, ...(stops && waiting.length > 0 && { help: "Send now", helpkeys: ["Esc"] }), fill: off ? "selected" : stops ? "text" : "accent", off, do: stops ? ["stop"] : ["send"] },
    icon(stops ? "stop" : "arrow-up", { size: 17, color: off ? "quiet" : stops ? "back" : "on" }));
  return col({ key: "below", wide: true, middle: true, px: 20, pb: 12, drop: ["attach"] },
    far && row({ pin: [-42, null, null, null], wide: true, center: true }, button("Latest messages", ["end"], "", { radius: 16, round: true })),
    // With a key each one stays the same when something comes before it, or the field would lose the keys.
    col({ key: "composer", maxw: wide, wide: true },
      over && col({ wide: true, pb: 6 }, over),
      !tall && voice,
      // What is chosen for the next message has a box of its own that goes behind the field, so the field keeps its corners.
      col({ h: 32, wide: true }, col({ pin: [0, 0, -14, 0], radius: [CORNER.large, CORNER.large, 0, 0], border: "line", fill: "lying" }),
        // The name and the + begin to be seen in the same line, 18 from the border of the field.
        row({ pin: [1, 8, null, 8], h: 31, gap: 2, fill: "lying" }, part("place", { shrink: true }),
          computer && part("machines"),
          col({ grow: 1, basis: 0 }),
          waits && text("Waits until the work ends", { size: 12, color: "quiet" }),
          ways.length > 0 && text(ways.map((way) => way.text).join(" · "), { size: 12, color: "quiet", cut: true, shrink: true, keyed: true }))),
      col({ key: "around the box", wide: true, raised: Boolean(words) }, col({ key: "box", wide: true, radius: CORNER.large, border: "strong", fill: "raised", shadow: LOW, pad: 1 }, col({ pin: [0, 0, 0, 0], radius: CORNER.large, border: "link", with: "draft" }),
        quoted && row({ wide: true, gap: 4, pl: WORDS - 1, pr: 8, pt: 8 }, quoteNode(quoted, { grow: 1, basis: 0 }), iconButton("x", "Do not quote it", ["unquote"], { size: 14, w: 26, h: 26 })),
        // On the home it is taller: what is written has all the width, from where the name begins, and the buttons go below it.
        tall ? [col({ wide: true, pl: 17, pr: 6, pt: 12 }, input), row({ wide: true, px: 7, pb: 7 }, add, col({ grow: 1, basis: 0 }), microphone, microphone && col({ w: 2 }), send)]
          : row({ key: "field and buttons", wide: true, middle: false },
            col({ w: WORDS - 1, end: true, pl: 7, pb: 7 }, add),
            col({ grow: 1, basis: 0, shrink: true, pr: 6, py: 11.75 }, input),
            microphone && col({ end: true, pr: 2, pb: 7 }, microphone),
            col({ end: true, pr: 7, pb: 7 }, send))), words && col({ pin: [0, 0, null, 0] }, wordsNode(app, words))),
      tall && voice));
}
