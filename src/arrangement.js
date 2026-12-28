/**
 * Where each part of the sidebars is for a person: at the left, at the right or hidden, in what order, and which ones are together, as tabs of one place.
 * A part is a view of a plugin, by its path, or one of OWN. The gateway keeps it by person, and the browser loads this file too.
 */

/** The parts that guri has without any plugin. A `list` starts below the area of links, and only lists go together: a view is never a tab. */
const OWN = [
  { id: "favorites", title: "Favorites", icon: "star", list: true, side: "left" },
  { id: "channels", title: "Channels", icon: "hash", list: true, side: "left" },
  { id: "direct", title: "Direct messages", icon: "users", list: true, side: "left" },
  { id: "agents", title: "Activity", icon: "bot", list: true, side: "right" },
];
const isList = (id) => OWN.some((one) => one.id === id);
export const LEAST_ROWS = 2;
export const PLACES = ["left", "right", "hidden"];

/**
 * @typedef {{ left: string[][], right: string[][], hidden: string[][], on: string[], folded: Record<string, boolean>, rows: Record<string, number> }} Places the groups of each side, from the top. `on` has the tabs that are in front, and `rows` how many are seen of a part that does not show them all
 * @typedef {{ side: string, i: number, join?: boolean }} Spot before the group at `i`, or with it. The part that goes there is not counted
 * @typedef {{ part: string, side?: string, before?: string | null, with?: string, front?: boolean, folded?: boolean, rows?: number | null }} Change a spot says what it is next to and not its number, because another screen can have moved the rest
 */

/** Every part that there is, in the order that they have at first. */
export const sidePartsOf = (views) => [...views.map(({ path, title, icon, kind = "list", place, short }) => ({ id: path, title, icon, kind, view: path, opens: place === "center", short: short ?? (kind === "board" ? undefined : path), list: false, side: "left" })), ...OWN];

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const listOf = (value) => Array.isArray(value) ? value : [];

/**
 * What a person has, with every part once. A new one goes next to the ones that are around it at first, and one that is not there now is left out.
 * @param {any} saved a person can have written anything in config.json
 * @param {{ id: string, side: string }[]} parts
 * @returns {Places}
 */
export function arranged(saved, parts) {
  const left = new Set(parts.map(({ id }) => id));
  const kept = (check) => (value) => Object.fromEntries(Object.entries(isObject(value) ? value : {}).filter(([id, one]) => parts.some((part) => part.id === id) && check(one)));
  const places = Object.fromEntries(PLACES.map((side) => [side, listOf(saved?.[side]).map((ids) => listOf(ids).filter((id) => left.delete(id))).flatMap((ids) => [...ids.filter((id) => !isList(id)).map((id) => [id]), ids.filter(isList)]).filter((ids) => ids.length)]));
  for (const [i, { id, side }] of parts.entries()) {
    if (!left.has(id)) continue;
    const [over, under] = [parts.slice(0, i), parts.slice(i + 1)].map((some) => some.map((one) => places[side].findIndex((ids) => ids.includes(one.id))).filter((at) => at >= 0));
    places[side].splice(over.length ? over.at(-1) + 1 : under[0] ?? places[side].length, 0, [id]);
  }
  return {
    ...places, on: listOf(saved?.on).filter((id) => parts.some((part) => part.id === id)),
    folded: kept((one) => typeof one === "boolean")(saved?.folded), rows: kept((one) => Number.isInteger(one) && one >= LEAST_ROWS)(saved?.rows),
  };
}

/** Each id that something saved has and its side, also the ones of a plugin that is off. */
const idsIn = (saved) => PLACES.flatMap((side) => listOf(saved?.[side]).flat().filter((id) => typeof id === "string").map((id) => ({ id, side })));

/** The parts that there are, with the ones that something saved has of a plugin that is off, which keep their place. */
export const withOff = (saved, parts) => [...idsIn(saved).filter(({ id }) => !parts.some((one) => one.id === id)), ...parts];

/**
 * How many groups, from the top of the left, are the area of links, where any part is a link with its icon. It is the cut that leaves the least on the wrong side: views below it, or lists over it, where one that starts further below weighs more, so a view that goes under Channels does not make a link of Channels.
 * @param {string[][]} groups the ones of the left
 * @param {{ id: string, list: boolean }[]} parts
 */
export function linksOf(groups, parts) {
  const lists = parts.filter(({ list }) => list).map(({ id }) => id);
  const isView = (ids) => ids.length === 1 && !lists.includes(ids[0]);
  const weightOf = (ids) => Math.max(1, ...ids.map((id) => lists.indexOf(id) + 1));
  let wrong = groups.filter(isView).length;
  let best = { count: 0, wrong };
  for (const [i, ids] of groups.entries()) {
    wrong += isView(ids) ? -1 : weightOf(ids);
    if (wrong < best.wrong || (wrong === best.wrong && isView(ids))) best = { count: i + 1, wrong };
  }
  return best.count;
}

export const frontOf = (ids, { on }) => ids.find((id) => on.includes(id)) ?? ids[0];
/** Until the person says it, a link is folded and a list is not. */
export const isFolded = (id, { folded }, isLink) => folded[id] ?? isLink;

/** @returns {Spot} */
export function spotOf(places, id) {
  const side = PLACES.find((one) => places[one].some((ids) => ids.includes(id)));
  const i = places[side].findIndex((ids) => ids.includes(id));
  return places[side][i].length > 1 ? { side, i, join: true } : { side, i };
}

export const without = (places, id) => ({
  ...places, on: places.on.filter((one) => one !== id),
  ...Object.fromEntries(PLACES.map((side) => [side, places[side].map((ids) => ids.filter((one) => one !== id)).filter((ids) => ids.length)])),
});

/** @param {Spot} spot @returns {Places} */
export function moved(places, id, { side, i, join }) {
  const next = without(places, id);
  next[side] = join ? next[side].map((ids, at) => at === i ? [...ids, id] : ids) : next[side].toSpliced(i, 0, [id]);
  return next;
}

/** Whether a part can be a tab with others. */
export const joins = (id, ids) => [id, ...ids].every(isList);

/** Every spot that a part can go to, from the top of the left to the end of the right. One that `favors`, for its first page, can go with Favorites. */
export const spotsFor = (places, id, favors = false) => ["left", "right"].flatMap((side) => {
  const rest = without(places, id)[side];
  return [...rest.flatMap((ids, i) => [{ side, i }, ...(joins(id, ids) || (favors && ids.includes("favorites")) ? [{ side, i, join: true }] : [])]), { side, i: rest.length }];
});

/** What takes a part to a spot. @returns {Change} */
export function changeTo(places, id, { side, i, join }) {
  const [near = null] = without(places, id)[side][i] ?? [];
  return join ? { part: id, with: near } : { part: id, side, before: near };
}

/** Does a change of a person. What a spot was next to can be somewhere else now: a tab goes with it, and the rest to the end of the side. */
export function changed(places, { part, side, before, with: near, front, folded, rows }) {
  let next = places;
  if (near !== undefined) {
    const { side: there, i } = spotOf(without(places, part), near);
    next = moved(places, part, { side: there, i, join: true });
  } else if (side) {
    const at = without(places, part)[side].findIndex((ids) => ids.includes(before));
    next = moved(places, part, { side, i: at < 0 ? without(places, part)[side].length : at });
  }
  if (front) {
    const { side: there, i } = spotOf(next, part);
    next = { ...next, on: [...next.on.filter((id) => !next[there][i].includes(id)), part] };
  }
  if (folded !== undefined) next = { ...next, folded: { ...next.folded, [part]: folded } };
  if (rows !== undefined) next = { ...next, rows: Object.fromEntries(Object.entries({ ...next.rows, [part]: rows }).filter(([, count]) => count !== null)) };
  return next;
}

/** Where a spot is, in words. */
export function saysOf(places, id, { side, i, join }, titleOf) {
  if (side === "hidden") return "hidden";
  const rest = without(places, id)[side];
  if (join) return `together with ${titleOf(rest[i][0])}${rest[i].length > 1 ? ` and ${rest[i].length - 1} more` : ""}`;
  if (i < rest.length) return `above ${rest[i].map(titleOf).join(" and ")} in the ${side} sidebar`;
  return rest.length ? `at the end of the ${side} sidebar` : `in the ${side} sidebar`;
}
