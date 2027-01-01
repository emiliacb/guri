/** What the start of a phone has, where no conversation is open and no sidebar is in sight. The browser loads this file too. */
import { fewer, isWithin } from "./inside.js";
import { doingOf, partOf, workOf } from "./jobs.js";

const DOES = { needs: "Needs you", working: "Working" };

/**
 * What waits for the person, and the places of each part in the order of the sidebars. Of what a place has inside, only what is new.
 * @param {any} app
 * @param {any[]} items the channels and the private conversations, each one with its `parent`
 * @param {(items: any[], opens: () => boolean) => any[]} tree gives them in rows, each one with its `depth`
 */
export function startOf(app, items, tree) {
  const me = app.me().name;
  const isNew = ({ id }) => app.unseen(id) > 0;
  const fresh = items.filter(isNew);
  const { seen } = fewer(items, { mustSee: (one) => fresh.some(({ name }) => isWithin(name, one.name)), most: () => 0 });
  const rows = tree(seen, () => true).map((row) => {
    const [doing] = row.name.startsWith("@") ? doingOf(app.places(), row.name.slice(1), me) : [];
    return { ...row, fresh: isNew(row), notifies: app.notifies(row.id), text: doing ? DOES[partOf(doing.progress, me)] ?? "" : "" };
  });
  const [channels, team] = [false, true].map((isTalk) => rows.filter(({ name }) => name.startsWith("@") === isTalk));
  return {
    needs: workOf(app.places(), app.agents(), { me, now: app.now() }).rows.filter(({ part }) => part === "needs"),
    channels, team,
    isFirst: !channels.length && !app.places().some(({ count }) => count),
    keyless: app.can("owner") ? app.agents().find(({ lacks }) => lacks) : undefined, // only the owner can add the key
  };
}
