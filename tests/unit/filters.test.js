import { expect, setSystemTime, test } from "bun:test";
import { FIRST, checkedOf, cleared, countOn, dayOf, groupsOf, handWith, placeBefore, seenOf, sorted, weeksOf } from "../../src/filters.js";

const NOW = new Date(2027, 2, 10, 15);
const at = (month, day, hour = 12) => new Date(2027, month - 1, day, hour).getTime();
const cards = [
  { id: 1, title: "trip 10", agent: "guri", last: at(3, 10, 0), needs: true }, { id: 2, title: "Trip 9", agent: "claude", last: at(3, 9, 23) },
  { id: 3, title: "bills", agent: "guri", last: at(3, 4, 0) }, { id: 4, title: "accounts", agent: "helper", last: at(3, 3, 23) }, { id: 5, title: "old", agent: "guri", last: at(2, 28, 23), needs: true },
];
const seen = (chosen) => seenOf(cards, { ...FIRST, ...chosen }).map(({ id }) => id);

test("each filter leaves its cards, in the days of who looks, and all of them have to fit", () => {
  setSystemTime(NOW);
  try {
    expect([seen({}), seen({ active: "today" }), seen({ active: "week" }), seen({ active: "month" })]).toEqual([[1, 2, 3, 4, 5], [1], [1, 2, 3], [1, 2, 3, 4]]);
    expect([seen({ active: {} }), seen({ active: { from: "2027-03-04" } }), seen({ active: { to: "2027-03-03" } }), seen({ active: { from: "2027-03-03", to: "2027-03-09" } })]).toEqual([[1, 2, 3, 4, 5], [1, 2, 3], [4, 5], [2, 3, 4]]);
    expect([seen({ agents: ["guri", "helper"] }), seen({ needs: true }), seen({ agents: ["guri"], needs: true, active: "month" })]).toEqual([[1, 3, 4, 5], [1, 5], [1]]);
  } finally { setSystemTime(); }
  const chosen = { ...FIRST, agents: ["guri"], active: {}, needs: true, sort: "name" };
  expect([countOn(chosen), countOn({ ...chosen, ...cleared() }), { ...chosen, ...cleared() }.sort]).toEqual([2, 0, "name"]);
});

test("the agents have how many cards each one has, also one that was chosen and has none now", () => {
  const [{ rows }] = groupsOf({ ...FIRST, agents: ["gone"] }, cards, (name) => name);
  expect(rows.map(({ title, count, checked, changes }) => [title, count, checked, changes])).toEqual([["claude", 1, false, ["gone", "claude"]], ["guri", 3, false, ["gone", "guri"]], ["helper", 1, false, ["gone", "helper"]], ["gone", 0, true, []]]);
});

test("only what can be chosen is kept", () => {
  expect(checkedOf({ agents: ["guri"], active: { from: "2028-02-29" }, sort: "hand", hand: [2, 1], person: "ana" })).toEqual({ agents: ["guri"], active: { from: "2028-02-29" }, sort: "hand", hand: [2, 1] });
  for (const wrong of [{ agents: "guri" }, { active: "constructor" }, { active: null }, { active: { from: "2027-02-29" } }, { needs: "yes" }, { sort: "size" }, { hand: [{}] }]) expect(() => checkedOf(wrong)).toThrow("cannot be");
});

test("by hand, a card goes next to the ones that are seen, the hidden ones stay with theirs, and a new one is at the top", () => {
  const ids = (list) => list.map(({ id }) => id);
  expect(ids(sorted(cards, { ...FIRST, sort: "name" }))).toEqual([4, 3, 5, 2, 1]);
  const guris = cards.filter(({ agent }) => agent === "guri"); // 2 and 4 are hidden
  const without = (id) => guris.filter((one) => one.id !== id);
  expect([handWith([cards], without(5), 5, 0), handWith([cards], without(1), 1, 1), handWith([cards], without(1), 1, 2), handWith([cards], [], 5, 0)]).toEqual([[5, 1, 2, 3, 4], [2, 3, 4, 1, 5], [2, 3, 4, 5, 1], [5, 1, 2, 3, 4]]);
  expect(ids(sorted(cards, { ...FIRST, sort: "hand", hand: [5, 3, 1, 2] }))).toEqual([4, 5, 3, 1, 2]);
});

test("a card that is left before another one of its column does not count itself", () => {
  expect([placeBefore(cards, 2, 0), placeBefore(cards, 2, 1), placeBefore(cards, 2, 2), placeBefore(cards, 2, 4), placeBefore(cards, 2)]).toEqual([0, 1, 1, 3, 4]);
  expect([placeBefore(cards, 9, 2), placeBefore(cards, 9), placeBefore([], 9)]).toEqual([2, 5, 0]);
});

test("the calendar has whole weeks from Monday, with the days that are chosen", () => {
  const weeks = weeksOf("2027-03-10", { from: "2027-03-30", to: "2027-04-02" });
  expect([weeks.length, weeks[0][0].label, weeks.at(-1).at(-1).day]).toEqual([5, "1 March 2027", "2027-04-04"]);
  expect(weeks.at(-1).map(({ n, out, inside, edge }) => [n, out, inside, edge])).toEqual([[29, false, false, false], [30, false, true, true], [31, false, true, false], [1, true, true, false], [2, true, true, true], [3, true, false, false], [4, true, false, false]]);
  expect(dayOf(new Date(2027, 0, 5, 23, 59))).toBe("2027-01-05");
});
