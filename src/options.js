/** What can be done with a row of a sidebar. Each screen shows the same options its own way. The browser loads this file too. */
import { awayOptions, levelOptions } from "./alerts.js";

/** A private conversation has the name of its agent, and what a view shows is not a channel. */
export const canRename = ({ view, header, name }) => !view && !header && (name.startsWith("#") || name.includes("/"));

/**
 * @typedef {{ title: string, is?: string, key?: string, checked?: boolean, inside?: Option[], run?: () => void }} Option with `inside`, one of those is the one that it has now. `is` names the ones that a screen can do its own way
 * @param {any} row what sidebar() says of it
 * @param {any[]} statuses
 * @param {any} me the row of the person who looks
 * @param {any} on what each option does, by name
 * @returns {Option[][]} in groups
 */
export function optionsOf(row, statuses, me, on) {
  const inside = row.more ? [{ title: "See what is inside", is: "inside", run: on.inside }] : [];
  const fold = { title: row.folded ? "Unfold" : "Fold", run: on.open };
  if (row.part && row.header) return [[fold]];
  if (row.view) return (row.header ? [[fold]] : [row.actions.map(({ title, key }, i) => ({ title, key: i ? key : "", run: () => on.action(i) })), inside]).filter((group) => group.length);
  if (row.header) {
    return [[fold], [
      { title: "Keep it above the others", checked: Boolean(row.pinned), run: () => on.edit({ pinned: !row.pinned }) },
      { title: "Folded when guri opens", checked: Boolean(row.collapsed), run: () => on.edit({ collapsed: !row.collapsed }) },
    ], [{ title: row.key ? `Change its key, ${row.key}` : "Give it a key", run: on.key }]];
  }
  const choices = [{ name: "", title: "No status" }, ...statuses.filter(({ busy }) => !busy).map(({ name, key }) => ({ name, title: name, key }))]
    .map(({ name, title, key }) => ({ title, key, checked: name === (row.status ?? ""), run: () => on.status(name) }));
  const away = awayOptions(me, on.away);
  const task = row.task ? [[...(row.task.state === "working" ? [{ title: "Stop it", is: "stop", run: on.stop }] : []), ...(row.task.state === "done" ? [] : [{ title: "Archive it", is: "archive", run: on.archive }])]].filter((group) => group.length) : [];
  return [[{ title: "Open", is: "open", run: on.open }, ...inside], ...task, [{ title: "Status", is: "status", inside: choices }, { title: "Notify me of", inside: levelOptions(row, on.alerts) }, ...(away.length ? [{ title: "If I do not see it, tell me", inside: away }] : [])],
    [{ title: "New channel inside…", is: "create", run: on.create }, ...(canRename(row) ? [{ title: "Rename…", is: "rename", run: on.rename }] : [])]];
}
