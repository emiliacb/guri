/** Where the person writes: the place that it goes to, the field with its buttons, and the row under it. */
import { CORNER, FLOATING, button, choiceNode, col, icon, iconButton, quoteNode, row, text } from "./elements.js";
import { WIDE, WORDS } from "./thread.js";

/** The corners of a box, clockwise from the top left one. The one at the bottom left is as the one at the bottom right. */
const CORNERS = (topLeft, topRight, bottom) => [topLeft, topRight, bottom, bottom];

/** The commands and the names that fit what is written. */
function wordsNode(app, { items, chosen }) {
  return col({ key: "words", pin: [null, 0, 4, 0], maxh: 322, scroll: "y", pad: 6, radius: CORNER.large, fill: "raised", border: "line", shadow: FLOATING, role: "list", label: "What fits" },
    items.map((item, i) => choiceNode(app, item, i, i === chosen)));
}

/**
 * @param {any} app
 * @param {{ written: string, words?: any, waiting: any[], far: boolean, hint?: string, quoted?: any, over?: any, ways?: { text: string }[], away: boolean, wide?: number }} how `far` when the end of the conversation is not seen, `quoted` the message that is answered, `over` what goes over the field, `ways` what the keys do with what they chose, `away` when the left sidebar has them, and how `wide` it can be
 */
export function composerTree(app, { written, words, waiting, far, hint, quoted, over, ways = [], away, wide = WIDE }) {
  const { state } = app;
  const name = app.titleOf(state.channel ?? state.to);
  const host = app.host(state.channel ?? state.to);
  const work = app.work(state.channel);
  const stops = !written.trim() && Boolean(work);
  const waits = Boolean(written.trim() && work && (name.startsWith("@") || written.includes(`@${work.bot}`)));
  const label = stops ? waiting.length ? "Stop, and send what waits" : "Stop what the agent is doing" : "Send";
  const hostName = host && (host.missing ? `${host.title} cannot be used now` : `Runs in ${host.title}`);
  const off = !stops && !written.trim();
  // The name, the + and the computer begin to be seen in the same line, where the corner of the field ends: 16 from its border. The box of each one is wider, and stays inside of the border.
  const under = [
    host && iconButton("computer", hostName, ["host"], { key: "host", help: hostName, ...(host.missing && { color: "bad" }) }),
    waits && text("Waits until the work ends", { size: 12, color: "quiet" }),
    ways.length > 0 && text(ways.map((way) => way.text).join(" · "), { size: 12, color: "quiet", cut: true, shrink: true, keyed: true }),
  ];
  return col({ wide: true, middle: true, px: 20, pt: 6, pb: 4, drop: ["attach"] },
    far && row({ pin: [-42, null, null, null], wide: true, center: true }, button("Latest messages", ["end"], "", { radius: 16, round: true })),
    col({ maxw: wide, wide: true },
      over && col({ wide: true, pb: 6 }, over),
      col({ h: 24, wide: true },
        row({ pin: [0, 8, null, 8], h: 24 }, row({ key: "place", h: 24, gap: 4, radius: CORNERS(CORNER.small, CORNER.small, 0), px: 8, hover: "hover", role: "button", label: "Go to another place, or create one", do: ["seek", undefined, "place"] }, text(name || "#", { size: 13, ...(name ? { weight: 500 } : { color: "quiet" }) }), icon("chevron-down", { size: 13 })))),
      col({ wide: true }, col({ key: "box", wide: true, radius: CORNERS(0, CORNER.large, CORNER.large), border: "strong", focused: "focus", except: "draft", fill: "raised", shadow: [1, 3, 0.06, 0.06], pad: 1 }, col({ pin: [0, 0, 0, 0], radius: CORNERS(0, CORNER.large, CORNER.large), border: "focus", with: "draft" }),
        quoted && row({ wide: true, gap: 4, pl: WORDS - 1, pr: 8, pt: 8 }, quoteNode(quoted, { grow: 1, basis: 0 }), iconButton("x", "Do not quote it", ["unquote"], { size: 14, w: 26, h: 26 })),
        row({ wide: true, middle: false },
          col({ w: WORDS - 1, end: true, pl: 7, pb: 9 }, iconButton("plus", "Add", ["add"], { key: "add" })),
          col({ grow: 1, basis: 0, shrink: true, pr: 6, py: 11.75 }, { t: "field", key: "draft", away, long: true, wide: true, minh: 22.5, maxh: 304 /* as HIGHEST in ui.rs */, size: 15, color: "text", label: "Message", submit: ["send"], hint: hint ?? `Message ${name}` }),
          col({ end: true, pr: 7, pb: 7 }, row({ key: "send", w: 32, h: 32, radius: CORNER.small, center: true, sinks: !off, role: "button", label, ...(stops && waiting.length > 0 && { help: "Send now", helpkeys: ["Esc"] }), fill: off ? "selected" : stops ? "text" : "accent", off, do: stops ? ["stop"] : ["send"] },
            icon(stops ? "stop" : "arrow-up", { size: 17, color: off ? "quiet" : stops ? "back" : "onaccent" }))))), words && col({ pin: [0, 0, null, 0] }, wordsNode(app, words))),
      col({ h: 30, wide: true }, row({ pin: [2, 16, null, host ? 10 : 16], h: 28, gap: 8 }, under))));
}
