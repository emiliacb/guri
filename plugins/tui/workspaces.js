/** The row over all the rest, with the workspaces of the person in their order. With only one there is no row. */
import { hitsOf, rowOf, textOf } from "./hits.js";
import { paint } from "./markdown.js";
import { clean, short } from "./text.js";
import { NEWS } from "./titles.js";

const ACROSS = { left: -1, right: 1 };
const NAME = 24;
const NUMBERS = 9; // Alt and a number, because a terminal does not get the main key with one

const says = ({ name }, i, isNew) => ` ${i < NUMBERS ? `${i + 1} ` : ""}${short(clean(name), NAME)}${isNew ? ` ${NEWS}` : ""} `;

/**
 * @param {object} options
 * @param {() => { name: string, address: string }[]} options.list
 * @param {string} options.front the address of the one that is open
 * @param {(address: string) => boolean} options.hasNews
 * @param {(address: string) => void} options.go
 * @param {() => void} options.add
 * @param {(address: string) => void} options.leave
 * @param {(options: { title: string, run?: () => void, inside?: any[] }[]) => void} options.offer shows what to choose from
 */
export function createRow({ list, front, hasNews, go, add, leave, offer }) {
  let all = list();
  let chosen; // the address of the one that has the keys
  let drawn; // what is on the screen

  const adds = { title: "Add a workspace", run: () => add() };
  const leaves = (address) => ({ title: address === front ? "Leave this workspace" : "Leave it", inside: [{ title: "Leave", key: "it closes your session there, and your account stays", run: () => leave(address) }, { title: "Cancel", run() {} }] });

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
        else if (key === "ctrl+o") offer([...(one === front ? [] : [{ title: "Open", run: () => go(one) }]), leaves(one), adds]);
        else return key === "escape" || key === "up" || key === "down";
      }
      return true;
    },
    /** What the person can do with the one that is open. */
    mine: () => all.length > 1 ? [adds, leaves(front)] : [adds],
    /** Alt and a number opens the one of that number. False if there is none. */
    goTo(key) {
      const { address } = (all.length > 1 && all[/^alt\+([1-9])$/.exec(key)?.[1] - 1]) || {};
      if (address) go(address);
      return Boolean(address);
    },
    /** @param {number} width what does not fit at the left goes out, so the one that has the keys, or else the one in front, is always seen */
    draw(width) {
      const items = all.map((one, i) => ({ address: one.address, text: says(one, i, one.address !== front && hasNews(one.address)) }));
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
