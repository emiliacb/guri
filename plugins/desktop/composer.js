/** Where the person writes: the place that it goes to, what waits to be read, the field and its buttons. */
import { canEdit } from "guri/ui";
import { FLOATING, button, choiceNode, col, icon, iconButton, quoteNode, row, space, text } from "./elements.js";
import { WIDE, WORDS } from "./thread.js";

function waitingRow(message, isMine, person, where) {
  const { id, author, content } = message;
  const link = (label, action, props) => row({ px: 8, radius: 6, hover: "hover", role: "button", label, key: `${label} ${id}`, do: action, ...props }, text(label, { size: 13, color: "quiet" }));
  return row({ key: `waits ${id}`, h: 36, wide: true, pl: WORDS - 11, pr: 6, gap: 2 },
    row({ gap: 12, grow: 1, basis: 0, shrink: true }, text("Waits", { size: 12, color: "quiet" }), author !== person && text(author, { size: 13, weight: 600, color: "quiet" }), text(content.text, { size: 13, cut: true, grow: 1, basis: 0, shrink: true })),
    where && row({ px: 6 }, text(where, { size: 12, color: "quiet" })),
    (isMine || canEdit(message)) && link("Edit", isMine ? ["take", id, true] : ["edit", "start", id], { help: "Take it back to where it was written", helpkeys: ["↑"] }), isMine && link("Remove", ["take", id, false]));
}

/** All of them in a box that goes on behind the field, which hides its end. */
const waitingNode = (rows) => rows.length > 0 && col({ h: Math.min(37 * rows.length, 270), wide: true }, col({ key: "waiting", pin: [0, 10, -14, 10], scroll: "y", pt: 1, pb: 14, px: 1, radius: 10, fill: "side", border: "line" }, rows.map((one, i) => [i > 0 && col({ h: 1, wide: true, fill: "line" }), one])));

/** The commands and the names that fit what is written. */
function wordsNode(app, { items, chosen }) {
  return col({ key: "words", pin: [null, 0, 4, 0], maxh: 322, scroll: "y", pad: 6, radius: 12, fill: "raised", border: "line", shadow: FLOATING, role: "list", label: "What fits" },
    items.map((item, i) => choiceNode(app, item, i, i === chosen)));
}

/**
 * @param {any} app
 * @param {{ written: string, words?: any, waiting: any[], busyWith: (message: any) => string | undefined, far: boolean, hint?: string, quoted?: any, over?: any, ways?: { text: string }[], away: boolean, wide?: number }} how `far` when the end of the conversation is not seen, `quoted` the message that is answered, `over` what goes over the field, `ways` what the keys do with what they chose, `away` when the left sidebar has them, and how `wide` it can be
 */
export function composerTree(app, { written, words, waiting, busyWith, far, hint, quoted, over, ways = [], away, wide = WIDE }) {
  const { state } = app;
  const name = app.titleOf(state.channel ?? state.to);
  const host = app.host(state.channel ?? state.to);
  const work = app.work(state.channel);
  const stops = !written.trim() && Boolean(work);
  const waits = Boolean(written.trim() && work && (name.startsWith("@") || written.includes(`@${work.bot}`)));
  const mine = waiting.findLast(({ author }) => author === state.person);
  const label = stops ? waiting.length ? "Stop, and send what waits" : "Stop what the agent is doing" : "Send";
  const off = !stops && !written.trim();
  return col({ wide: true, middle: true, px: 20, pt: 6, pb: 18, drop: ["attach"] },
    far && row({ pin: [-42, null, null, null], wide: true, center: true }, button("Latest messages", ["end"], "", { radius: 16 })),
    col({ maxw: wide, wide: true, gap: 6 },
      over,
      col({ h: 24, wide: true }, // so its text starts where the field does
        row({ pin: [0, 0, null, -6], h: 24, gap: 8 }, row({ key: "place", h: 24, gap: 4, radius: 6, px: 6, hover: "hover", role: "button", label: "Go to another place, or create one", help: "Go to another place, or create one", do: ["seek", undefined, "place"] }, text(name || "#", { size: 13, ...(name ? { weight: 500 } : { color: "quiet" }) }), icon("chevron-down", { size: 13 })), ways.length > 0 && text(ways.map((way) => way.text).join(" · "), { size: 12, color: "quiet", cut: true, shrink: true, keyed: true }))),
      col({ wide: true }, waitingNode(waiting.map((message) => waitingRow(message, message === mine, state.person, !work && busyWith(message)))), col({ wide: true }, col({ key: "box", wide: true, radius: 14, border: "strong", focused: "focus", except: "draft", fill: "raised", shadow: [1, 3, 0.06, 0.06], pad: 1 }, col({ pin: [0, 0, 0, 0], radius: 14, border: "focus", with: "draft" }),
        quoted && row({ wide: true, gap: 4, pl: WORDS - 1, pr: 8, pt: 8 }, quoteNode(quoted, { grow: 1, basis: 0 }), iconButton("x", "Do not quote it", ["unquote"], { size: 14, w: 26, h: 26 })),
        col({ wide: true, pl: WORDS - 1, pr: 14, pt: 12, pb: 4 }, { t: "field", key: "draft", away, long: true, wide: true, minh: 23, maxh: 304 /* as HIGHEST in ui.rs */, size: 15, color: "text", label: "Message", submit: ["send"], hint: hint ?? `Message ${name}` }),
        row({ wide: true, gap: 2, pl: WORDS - 6.5, pr: 8, pt: 4, pb: 8 }, // the first icon, and not its button, is under the text
          iconButton("image", "Attach images", ["images"], { help: "Attach images. They can be pasted or dropped too" }),
          iconButton("sticker", "Stickers", ["stickers", "toggle"], { key: "stickers" }),
          host && iconButton("computer", host.missing ? `${host.title} cannot be used now` : `Runs in ${host.title}`, ["host"], { key: "host", ...(host.missing && { color: "bad" }) }),
          space(),
          waits && text("Waits until the work ends", { size: 12, color: "quiet", pr: 8 }),
          row({ key: "send", w: 32, h: 32, radius: 9, center: true, sinks: !off, role: "button", label, help: label, helpkeys: [stops ? "Esc" : "Enter"], fill: off ? "selected" : stops ? "text" : "accent", off, do: stops ? ["stop"] : ["send"] },
            icon(stops ? "stop" : "arrow-up", { size: 17, color: off ? "quiet" : stops ? "back" : "onaccent" })))), words && col({ pin: [0, 0, null, 0] }, wordsNode(app, words))))));
}
