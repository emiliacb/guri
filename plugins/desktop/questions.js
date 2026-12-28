/** What an agent asks to go on, over the field: one question at a time. What was answered until now is in createQuestion(). */
import { shownName } from "guri/ui";
import { CORNER, around, avatar, button, col, icon, row, text } from "./elements.js";
import { WORDS } from "./thread.js";

/** With nothing written the numbers choose, and the arrows with Enter. */
export const questionKeys = ({ choices }) => Object.fromEntries(["up", "down", "enter", ...choices.map(({ number }) => number).filter((number) => number < 10).map(String)].map((key) => [key, ["press", key]]));

const KINDS = { Next: "primary", Send: "primary" };

/**
 * @param {any} app
 * @param {any} question what shown() of createQuestion() gives
 */
export function questionTree(app, { text: asked, why, many, failed, step, choices, chosen }) {
  const place = app.places().find(({ id }) => id === app.state.channel);
  const { agent } = place.progress;
  const called = shownName(app, agent);
  const all = choices.map((choice, i) => ({ ...choice, do: ["ask", i], ring: i === chosen }));
  const after = all.filter(({ number }) => !number).toSorted((a, b) => (a.title in KINDS) - (b.title in KINDS));
  return col({ key: "question", pb: 6, wide: true, enter: "question" }, col({ key: "asked", wide: true, border: "waitedge", thick: 2, radius: CORNER.huge, fill: "lying", shadow: "asks", px: 15, pt: 15.5, pb: 16, role: "status", label: `${called} asks` },
    row({ gap: 8, pl: 1, wide: true }, avatar(app, agent), text(`${called} ${failed ? "could not go on" : "asks"}`, { size: 13, color: "quiet", grow: 1 }), step && text(step, { size: 13, tabular: true, color: "quiet" })),
    text(asked, { size: 16, line: 21.6, weight: 600, track: -0.005, px: 1, pt: 8, wrap: true, pretty: true, select: true, role: "heading" }),
    why && text(why, { color: "quiet", px: 1, pt: 2, wrap: true, select: true }),
    all.some(({ number }) => number) && col({ wide: true, pt: 10 }, col({ wide: true, gap: 2, py: 5, key: `options ${step}`, scroll: "y", maxh: 296 }, all.filter(({ number }) => number).map(({ number, title, note, picked, ring, do: action }) =>
      row({ key: `answer ${number}`, middle: false, px: 8, py: 7, gap: 11, radius: CORNER.medium, wide: true, ring, hover: "hover", role: many ? "checkbox" : "radio", label: title, checked: picked, do: action, fill: "raised", ...(picked && { border: "waitedge", thick: 2 }) },
        col({ pt: 1 }, row({ w: 20, h: 20, radius: CORNER.mark, center: true, ...(picked ? { fill: "text" } : { border: "strong" }) }, many ? picked && icon("check", { size: 12, color: "back" }) : text(number, { size: 11.5, weight: 500, color: picked ? "back" : "quiet" }))),
        col({ grow: 1, basis: 0, shrink: true }, text(title, { size: 14.5, line: 20.3, weight: 500, wrap: true }), note && text(note, { size: 13, line: 17.55, color: "quiet", wrap: true })))))),
    after.length > 0 && row({ gap: 6, wide: true, end: true, px: 1, pt: 10 }, after.map(({ title, ring, do: action }) => button(title, action, KINDS[title], { key: `question ${title}`, lead: ring && around(-1, CORNER.medium - 1) })))));
}

/**
 * How a chat between two people is, and what they can say of it.
 * @param {any} telling what shown() of createTelling() gives
 */
export const tellingTree = ({ says, choices }) => row({ key: "telling", wide: true, minh: 26, gap: 6, pl: WORDS, role: "status", label: says },
  text(says, { size: 13, color: "quiet", cut: true, grow: 1, basis: 0, shrink: true }),
  choices.map(({ title, primary }, i) => button(title, ["tell", i], primary ? "primary" : "", { small: true, key: `tell ${title}` })));
