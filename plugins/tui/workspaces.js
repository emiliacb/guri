/** The row over all the rest, with the workspaces of the person in their order. With only one there is no row. */
import { movesIn, nameFor, problemAt } from "guri/ui";
import { hitsOf, rowOf, textOf } from "./hits.js";
import { paint } from "./markdown.js";
import { clean, short } from "./text.js";
import { NEWS } from "./titles.js";

const ACROSS = { left: -1, right: 1 };
const NAME = 24;
const NUMBERS = 9; // Alt and a number, because a terminal does not get the main key with one

const says = ({ name }, i, { isNew, named }) => ` ${i < NUMBERS ? `${i + 1} ` : ""}${short(clean(name), NAME)}${isNew ? ` ${NEWS}${named || ""}` : ""} `;

/**
 * @param {object} options
 * @param {() => { name: string, address: string }[]} options.list
 * @param {string} options.front the address of the one that is open
 * @param {(address: string) => { isNew: boolean, named: number }} options.newsOf `named` is how many of the new messages name the person
 * @param {(address: string) => void} options.go
 * @param {() => { name: string, address: string } | undefined} options.missed the one that did not answer the last time
 * @param {() => void} options.add
 * @param {(address: string) => void} options.leave
 * @param {(address: string, step: 1 | -1) => void} options.move
 * @param {(options: { title: string, run?: () => void, inside?: any[] }[]) => void} options.offer shows what to choose from
 */
export function createRow({ list, front, newsOf, go, missed, add, leave, move, offer }) {
  let all = list();
  let chosen; // the address of the one that has the keys
  let drawn; // what is on the screen

  const optionsOf = (address) => {
    const at = all.findIndex((one) => one.address === address);
    return [
      { title: "Move", inside: movesIn(all, at, (step) => move(address, step)) },
      { title: "Leave", inside: [{ title: `Leave ${all[at].name}`, key: "it closes your session there, and your account stays", run: () => leave(address) }, { title: "Cancel", run() {} }] },
    ];
  };

  const row = {
    /** There can be another one, or one less. */
    refresh() { all = list(); },
    isThere: () => all.length > 1,
    hasKeys: () => chosen !== undefined,
    enter() { chosen = front; },
    leave() { chosen = undefined; },
    /** What a key does while the row has them. False if it is for something else, and then the row gives them up. */
    press(key) {
      const at = all.findIndex(({ address }) => address === chosen);
      if (key === "tab" || key === "shift+tab") return false;
      if (ACROSS[key]) chosen = all[(at + ACROSS[key] + all.length) % all.length].address;
      else {
        const one = chosen;
        row.leave();
        if (key === "enter") go(one);
        else if (key === "ctrl+o") offer(optionsOf(one));
        else return key === "escape" || key === "up" || key === "down";
      }
      return true;
    },
    /** What the menu of the person has. */
    mine: () => [{ title: "Add a workspace", run: () => add() }],
    name: () => clean(all.find(({ address }) => address === front)?.name ?? nameFor(front)),
    /** What goes after a notice, if it is the one of a workspace that did not answer. */
    retry(notice) {
      const { name, address } = missed() ?? {};
      return address && notice === problemAt(name, { away: true }) ? ["  ", { text: paint("4;90", "Retry"), run: () => go(address) }] : [];
    },
    /** Alt and a number opens the one of that number. False if there is none. */
    goTo(key) {
      const { address } = (all.length > 1 && all[/^alt\+([1-9])$/.exec(key)?.[1] - 1]) || {};
      if (address) go(address);
      return Boolean(address);
    },
    /** @param {number} width what does not fit at the left goes out, so the one that has the keys, or else the one in front, is always seen */
    draw(width) {
      const items = all.map((one, i) => ({ address: one.address, text: says(one, i, one.address === front ? {} : newsOf(one.address)) }));
      const at = items.findIndex(({ address }) => address === (chosen ?? front));
      let first = at;
      for (let used = 0; first >= 0 && (used += Bun.stringWidth(items[first].text) + 1) <= width; first--);
      drawn = rowOf(...items.slice(Math.min(first + 1, Math.max(0, at))).flatMap(({ address, text }) => [
        { text: paint(address === chosen ? 7 : address !== front ? 90 : chosen === undefined ? 7 : 1, text), run: () => go(address) }, " ",
      ]));
      return short(textOf(drawn), width);
    },
    click: (column) => hitsOf([drawn]).find(({ from, to }) => column > from && column <= to)?.run(),
  };
  return row;
}
