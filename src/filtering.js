/** What a person chooses in the filters of a board: it is seen at once, and the path of the board keeps it. The browser loads this file too. */
import { cleared, countOn, dayOf, groupsOf, moved, startOf, weeksOf } from "./filters.js";
import { ACROSS, STEP } from "./keys.js";

/**
 * @param {object} options
 * @param {Record<string, any>} options.state `filtering` says whether the panel is open
 * @param {(path: string, input: object) => Promise<any>} options.edit
 * @param {() => void} options.redraw
 */
export function createFiltering({ state, edit, redraw }) {
  let path; // the one that keeps what is chosen
  let mine = {}; // what was changed and the board does not say yet
  let chosen;
  let day; // the one that the calendar is on, once somebody moved it
  let isPicking = false; // whether the arrows are for the calendar
  let waiting = 0;
  let saving = Promise.resolve();

  /** What is chosen, with `filters` as the board says them. */
  function read(filters) {
    if (filters.path !== path) {
      ({ path } = filters);
      mine = {};
    }
    if (!waiting) mine = Object.fromEntries(Object.entries(mine).filter(([name, value]) => JSON.stringify(value) !== JSON.stringify(filters.chosen[name])));
    return chosen = { ...filters.chosen, ...mine };
  }

  /** Changes something of what is chosen. The changes are saved one after another, so the last one is the one that stays. */
  function change(changes) {
    const to = path;
    mine = { ...mine, ...changes };
    waiting++;
    saving = saving.then(() => edit(to, changes)).then((saved) => {
      waiting--;
      if (!saved && to === path) mine = {};
      redraw();
    });
    redraw();
  }

  const isBetween = () => typeof chosen.active === "object";
  const dayNow = () => day ?? chosen.active.to ?? chosen.active.from ?? dayOf(new Date());

  /** Takes a day: the first one, and then the other end. */
  function pick(one) {
    const { from, to } = chosen.active;
    const isFirst = !from || to;
    day = one;
    isPicking &&= isFirst;
    change({ active: isFirst ? { from: one } : { from: from < one ? from : one, to: from < one ? one : from } });
  }

  function turn(months) {
    const date = startOf(`${dayNow().slice(0, 8)}01`);
    day = dayOf(new Date(date.getFullYear(), date.getMonth() + months, 1));
    redraw();
  }

  function calendar() {
    const at = dayNow();
    return { title: startOf(at).toLocaleDateString("en-GB", { month: "long", year: "numeric" }), weeks: weeksOf(at, chosen.active), at: isPicking ? at : undefined, pick, turn };
  }

  function toggle(open = !state.filtering) {
    state.filtering = open;
    isPicking = false;
    redraw();
  }

  return {
    read,
    change,
    toggle,
    clear: () => change(cleared()),
    /** What a screen draws: how many are `on` and a `key` that is another one when they are, how many cards are `seen` of `all`, and the `groups` of the panel while it is `open`, where a row can have the `calendar`. */
    shown(cards, seen) {
      const dates = state.filtering && isBetween() ? calendar() : undefined;
      const groups = state.filtering ? groupsOf(chosen, cards).map((group) => ({ ...group, rows: group.rows.map(({ changes, days, ...row }) => ({
        ...row, id: `${group.name} ${row.id}`, ...(days && dates && { calendar: dates }),
        run(byKeys = false) {
          isPicking = Boolean(days) && byKeys;
          if (days && isBetween()) return redraw();
          if (days) day = undefined;
          change({ [group.name]: changes });
        },
      })) })) : [];
      const { sort, hand, ...hides } = chosen;
      return { open: Boolean(state.filtering), key: JSON.stringify(hides), on: countOn(chosen), all: cards.length, seen, sort, groups, calendar: dates };
    },
    isPicking: () => isPicking,
    /** Whether the calendar had the keys, which it leaves. */
    leave() {
      const had = isPicking;
      isPicking = false;
      return had;
    },
    /** The arrows go to another day and Enter takes it. */
    press(key) {
      if (key === "enter") return pick(dayNow());
      const days = STEP[key] ? STEP[key] * 7 : ACROSS[key];
      if (days) day = moved(dayNow(), days);
    },
  };
}
