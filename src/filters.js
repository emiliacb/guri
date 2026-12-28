/**
 * Which cards of a board a person sees and in what order, as they chose it. A board that has `filters` says what is chosen and the path that keeps
 * it. Another filter is one more in FILTERS: every screen draws them from there. The browser loads this file too.
 */
import { byId } from "./view.js";

/**
 * `active` is the name of a span, or two days like 2027-01-31, where one can be missing. `hand` has the ids of the cards in the order that the person gave them.
 * @typedef {{ agents: string[], active: string | { from?: string, to?: string }, needs: boolean, sort: "last" | "name" | "hand", hand: (string | number)[] }} Chosen
 */
export const FIRST = { agents: [], active: "any", needs: false, sort: "last", hand: [] };
const SPANS = { any: "Any time", today: "Today", week: "Last 7 days", month: "This month" };
const SORTS = { last: "Last activity", name: "Name", hand: "By hand" };
/** The days of a calendar, in its order. */
export const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const DAY = /^\d{4}-\d\d-\d\d$/;

// ─── The days, in the clock of who looks ─────────────────────────────────────────────────────────

/** A day of the calendar as text, which is not the one of the clock of London. */
export const dayOf = (date) => [String(date.getFullYear()).padStart(4, "0"), ...[date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0"))].join("-");
/** The start of a day, some days after. A day can have 23 or 25 hours, so none is added as time. */
export function startOf(day, after = 0) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date + after);
}
const isDay = (text) => typeof text === "string" && DAY.test(text) && dayOf(startOf(text)) === text;
export const moved = (day, days) => dayOf(startOf(day, days));

/** From when, and until before when, in milliseconds. */
function spanOf(active, today = dayOf(new Date())) {
  const [from, to] = active === "today" ? [today, today] : active === "week" ? [moved(today, -6), today] : active === "month" ? [`${today.slice(0, 8)}01`, today] : [active.from, active.to];
  return [from ? startOf(from).getTime() : -Infinity, to ? startOf(to, 1).getTime() : Infinity];
}

/** The weeks that a calendar shows of the month of a day, from Monday, each day with the `label` that is said of it and whether it is `out` of that month and `inside` what is chosen. */
export function weeksOf(day, { from, to } = {}) {
  const [first, today] = [`${day.slice(0, 8)}01`, dayOf(new Date())];
  const start = moved(first, -((startOf(first).getDay() + 6) % 7));
  const [low, high] = [from ?? to, to ?? from];
  const days = Array.from({ length: 42 }, (_, i) => moved(start, i)).map((one) => ({ day: one, n: Number(one.slice(8)), label: startOf(one).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }), out: one.slice(0, 7) !== day.slice(0, 7), today: one === today, edge: one === low || one === high, inside: one >= low && one <= high }));
  return Array.from({ length: 6 }, (_, i) => days.slice(i * 7, i * 7 + 7)).filter((week) => week.some(({ out }) => !out));
}

/** What a calendar shows of the month of a day, with its name. */
export const monthOf = (day, chosen) => ({ title: startOf(day).toLocaleDateString("en-GB", { month: "long", year: "numeric" }), weeks: weeksOf(day, chosen) });

// ─── The filters ─────────────────────────────────────────────────────────────────────────────────

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const isSpan = (value) => typeof value === "object" && value !== null;
const spanText = (day) => day ? startOf(day).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(day.slice(0, 4) !== dayOf(new Date()).slice(0, 4) && { year: "numeric" }) }) : "…";

/**
 * `isOn` says if it hides something, `fits` whether a card is still seen, `takes` whether a value can be kept, and `rows` what a person chooses in it: each one with what it `changes`.
 * With `many` more than one can be chosen.
 */
export const FILTERS = [
  {
    name: "agents", title: "Who", many: true,
    takes: (value) => Array.isArray(value) && value.every((one) => typeof one === "string"),
    isOn: (value) => value.length > 0,
    fits: ({ agent }, value) => value.includes(agent),
    rows: (value, cards, called) => [...new Set([...cards.map(({ agent }) => agent).filter(Boolean).sort((a, b) => byName.compare(called(a), called(b))), ...value])]
      .map((agent) => ({ id: agent, title: called(agent), agent, count: cards.filter((card) => card.agent === agent).length, checked: value.includes(agent), changes: value.includes(agent) ? value.filter((one) => one !== agent) : [...value, agent] })),
  },
  {
    name: "active", title: "Last activity",
    takes: (value) => Object.hasOwn(SPANS, value) || (isSpan(value) && [value.from, value.to].every((day) => day === undefined || isDay(day))),
    isOn: (value) => isSpan(value) ? Boolean(value.from || value.to) : value !== "any",
    fits({ last }, value) {
      const [from, before] = spanOf(value);
      return last >= from && last < before;
    },
    rows: (value) => [
      ...Object.entries(SPANS).map(([id, title]) => ({ id, title, checked: value === id, changes: id })),
      { id: "between", title: "Between two dates", text: isSpan(value) && (value.from || value.to) ? `${spanText(value.from)} – ${spanText(value.to)}` : "", checked: isSpan(value), changes: isSpan(value) ? value : {}, days: true },
    ],
  },
  {
    name: "needs", title: "", many: true,
    takes: (value) => typeof value === "boolean",
    isOn: Boolean,
    fits: ({ needs }) => Boolean(needs),
    rows: (value, cards) => [{ id: "needs", title: "Needs you", count: cards.filter(({ needs }) => needs).length, checked: value, changes: !value }],
  },
];

const ORDER = {
  name: "sort", title: "Order",
  takes: (value) => Object.hasOwn(SORTS, value),
  rows: (value) => Object.entries(SORTS).map(([id, title]) => ({ id, title, checked: value === id, changes: id })),
};
const KEPT = [...FILTERS, ORDER, { name: "hand", takes: (value) => Array.isArray(value) && value.every((one) => ["string", "number"].includes(typeof one)) }];

/** Only what can be kept of a change, or it throws with what is wrong. */
export function checkedOf(change) {
  const wrong = KEPT.find(({ name, takes }) => change[name] !== undefined && !takes(change[name]));
  if (wrong) throw new Error(`${wrong.name} cannot be ${JSON.stringify(change[wrong.name])}`);
  return Object.fromEntries(KEPT.filter(({ name }) => change[name] !== undefined).map(({ name }) => [name, change[name]]));
}

const onIn = (chosen) => FILTERS.filter(({ name, isOn }) => isOn(chosen[name]));
/** How many are on. The order hides nothing, so it is not one. */
export const countOn = (chosen) => onIn(chosen).length;
/** What there is to change so none is on. */
export const cleared = () => Object.fromEntries(FILTERS.map(({ name }) => [name, FIRST[name]]));
/** What a panel has, in its groups. `called` gives the name that is shown of somebody. */
export const groupsOf = (chosen, cards, called) => [...FILTERS, ORDER].map(({ name, title, many = false, rows }) => ({ name, title, many, rows: rows(chosen[name], cards, called) }));
/** The cards that are still seen. */
export function seenOf(cards, chosen) {
  const on = onIn(chosen);
  return cards.filter((card) => on.every(({ name, fits }) => fits(card, chosen[name])));
}

// ─── The order ───────────────────────────────────────────────────────────────────────────────────

/** The cards of a column in the order that was chosen. The board gives them by their last activity, and by hand a new one is at the top. */
export function sorted(cards, { sort, hand }) {
  if (sort === "name") return cards.toSorted((a, b) => byName.compare(a.title, b.title));
  if (sort !== "hand") return cards;
  const places = new Map(hand.map((id, i) => [id, i]));
  return cards.toSorted((a, b) => (places.get(a.id) ?? -1) - (places.get(b.id) ?? -1));
}

/**
 * The order by hand after a card is left at a place of a column. It goes next to a card that is seen, and the hidden ones stay next to the ones that they had.
 * @param {any[][]} columns all the cards of each column, also the hidden ones, as they are ordered now
 * @param {any[]} seen the ones that are seen in the column where it is left, without it
 */
export function handWith(columns, seen, id, at) {
  const hand = columns.flat().map((card) => card.id).filter((one) => one !== id);
  const below = seen[at];
  const place = below ? hand.indexOf(below.id) : seen.length ? hand.indexOf(seen.at(-1).id) + 1 : 0;
  return hand.toSpliced(place, 0, id);
}

/** Where a card is among the others of its column. */
export const placeOf = (cards, id) => cards.indexOf(byId(cards, id));

/** The place among the others that a card has when it is left before the one that is `before` in a column, or after all of them. It can be of that column already. */
export function placeBefore(cards, id, before = Infinity) {
  const from = placeOf(cards, id);
  return Math.min(before, cards.length) - (from >= 0 && from < before ? 1 : 0);
}
