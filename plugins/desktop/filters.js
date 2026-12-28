/** The filters of a board: what is over it, and the panel beside its columns. What there is to choose is in createCenter(). */
import { calendarTree } from "./calendar.js";
import { CORNER, avatar, button, col, icon, row, text } from "./elements.js";

export const PANEL = 248;
const LEAST = 320; // of the board beside the panel. With less, the panel is over it

/** Whether the board has its place beside the panel. */
export const isBeside = (filters, room) => filters.open && room >= PANEL + LEAST;

/** What the keys chose, below what it has. */
const picked = (is, props) => is && col({ pin: [0, 0, 0, 0], radius: CORNER.medium, fill: "selected", keyed: true, ...props });
const MARK = { w: 16, h: 16, center: true, thick: 1.5 };

const badge = (count) => row({ h: 18, minw: 18, px: 5, radius: 9, round: true, center: true, fill: "accent" }, text(count, { size: 11.5, line: 18, weight: 600, tabular: true, color: "onaccent" }));

/** How many filters are on, what clears them and what opens the panel. */
export function filterBar({ open, on, all, seen }, chosen, isShort) {
  const ring = (id) => picked(chosen === id, { border: "quiet", thick: 1.5 });
  const lit = (id) => chosen === id && { chosen: true };
  return row({ key: "filter bar", gap: 4 },
    on > 0 && !isShort && text(`${seen} of ${all}`, { size: 13, tabular: true, color: "quiet", pr: 4, role: "status" }),
    on > 0 && row({ key: "clear", h: 32, px: 8, radius: CORNER.medium, group: true, ...lit("clear"), hover: "hover", role: "button", label: "Clear the filters", do: ["center", "follow", "clear"] }, ring("clear"), text("Clear", { color: "quiet", lit: "text" })),
    row({ key: "filters", h: 32, px: 10, gap: 8, radius: CORNER.medium, group: true, ...lit("filters"), hover: open ? "selected" : "hover", ...(open && { fill: "selected" }), role: "button", label: on ? `Filters, ${on} on` : "Filters", expanded: open, do: ["center", "follow", "filters"] }, ring("filters"),
      icon("filter", { size: 16, color: open ? "text" : "quiet", lit: "text" }), !isShort && text("Filters", { color: open ? "text" : "quiet", lit: "text" }), on > 0 && badge(on)));
}

/** The mark of one that is chosen: with others in a square, and alone in a circle. */
const tick = (many, checked) => many
  ? row({ ...MARK, radius: CORNER.mark, border: checked ? "accent" : "strong", ...(checked && { fill: "accent" }) }, checked && icon("check", { size: 12, color: "onaccent" }))
  : row({ ...MARK, radius: 8, round: true, border: checked ? "accent" : "strong" }, checked && col({ w: 7, h: 7, radius: 3.5, round: true, fill: "accent" }));

function choiceNode(app, { id, title, text: about, agent, count, checked, calendar }, many, chosen) {
  const color = checked ? "text" : "quiet";
  return [
    row({ key: id, minh: 32, px: 8, gap: 9, wide: true, radius: CORNER.medium, group: true, ...(id === chosen && { chosen: true }), hover: "hover", role: many ? "checkbox" : "radio", label: title, checked, do: ["center", "follow", id] }, picked(id === chosen),
      tick(many, checked), agent && avatar(app, agent),
      col({ grow: 1, basis: 0, shrink: true, ...(about && { pt: 5, pb: 3 }) }, text(title, { color, lit: "text", cut: true }), about && text(about, { size: 12, line: 16, y: -3, color: "quiet", cut: true })),
      count !== undefined && text(count, { size: 12, tabular: true, color: "quiet" })),
    calendar && calendarTree(calendar, "center"),
  ];
}

/** @param {boolean} there whether it was there before, so it does not come from its side */
export const panelTree = (app, { groups }, chosen, there, isOver) => col({ key: "filter panel", pin: [0, null, 0, 0], w: PANEL, enter: "left", there, fill: "back", sides: [0, 1, 0, 0], ...(isOver && { shadow: [8, 30, 0.14, 0.5] }) },
  col({ key: "filter list", scroll: "y", grow: 1, basis: 0, wide: true, pl: 10, pr: 11, pt: 10, pb: 20, gap: 12 }, groups.map(({ name, title, many, rows }) => col({ key: `filter ${name}`, wide: true },
    title && text(title, { size: 12, weight: 600, color: "quiet", pt: 8, px: 8, pb: 4, role: "heading" }), rows.map((one) => choiceNode(app, one, many, chosen))))));

/** What is said when no card fits. */
export const clearButton = () => button("Clear", ["center", "follow", "clear"], "", { small: true, key: "clear all" });
