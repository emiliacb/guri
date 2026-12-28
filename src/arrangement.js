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
 * @typedef {{ left: string[][], right: string[][], hidden: string[][], links: string[], on: string[], folded: Record<string, boolean>, rows: Record<string, number> }} Places the groups of each side, from the top. `links` has the parts of the area of links, which are the first ones of the left, each one alone, `on` has the tabs that are in front, and `rows` how many are seen of a part that does not show them all
 * @typedef {{ side: string, i: number, join?: boolean, link?: boolean }} Spot before the group at `i`, or with it, and whether it is a `link` there: where the links end it can be the last one or the first list. The part that goes there is not counted
 * @typedef {{ part: string, side?: string, before?: string | null, with?: string, link?: boolean, front?: boolean, folded?: boolean, rows?: number | null }} Change a spot says what it is next to and not its number, because another screen can have moved the rest
 */

/** Every part that there is, in the order that they have at first. */
export const sidePartsOf = (views) => [...views.map(({ path, title, icon, kind = "list", short }) => ({ id: path, title, icon, kind, view: path, short: short ?? (kind === "board" ? undefined : path), list: false, side: "left" })), ...OWN];

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const listOf = (value) => Array.isArray(value) ? value : [];

/**
 * What a person has, with every part once. Without `links` nothing says the form of each part, and all is as at first. A new one goes next to the ones that are around it at first, and one that is not there now is left out.
 * @param {any} saved a person can have written anything in config.json
 * @param {{ id: string, side: string }[]} parts
 * @returns {Places}
 */
export function arranged(saved, parts) {
  if (!Array.isArray(saved?.links)) saved = undefined;
  const left = new Set(parts.map(({ id }) => id));
  const kept = (check) => (value) => Object.fromEntries(Object.entries(isObject(value) ? value : {}).filter(([id, one]) => parts.some((part) => part.id === id) && check(one)));
  const places = Object.fromEntries(PLACES.map((side) => [side, listOf(saved?.[side]).map((ids) => listOf(ids).filter((id) => left.delete(id))).flatMap((ids) => [...ids.filter((id) => !isList(id)).map((id) => [id]), ids.filter(isList)]).filter((ids) => ids.length)]));
  const last = places.left.findIndex((ids) => ids.length > 1 || !saved.links.includes(ids[0]));
  const links = places.left.slice(0, last < 0 ? undefined : last).flat();
  for (const [i, { id, side }] of parts.entries()) {
    if (!left.has(id)) continue;
    const [over, under] = [parts.slice(0, i), parts.slice(i + 1)].map((some) => some.map((one) => places[side].findIndex((ids) => ids.includes(one.id))).filter((at) => at >= 0));
    const at = over.length ? over.at(-1) + 1 : under[0] ?? places[side].length;
    places[side].splice(at, 0, [id]);
    if (side === "left" && (at < links.length || (at === links.length && !isList(id)))) links.splice(at, 0, id);
  }
  return {
    ...places, links, on: listOf(saved?.on).filter((id) => parts.some((part) => part.id === id)),
    folded: kept((one) => typeof one === "boolean")(saved?.folded), rows: kept((one) => Number.isInteger(one) && one >= LEAST_ROWS)(saved?.rows),
  };
}

/** Each id that something saved has and its side, also the ones of a plugin that is off. */
const idsIn = (saved) => PLACES.flatMap((side) => listOf(saved?.[side]).flat().filter((id) => typeof id === "string").map((id) => ({ id, side })));

/** The parts that there are, with the ones that something saved has of a plugin that is off, which keep their place. */
export const withOff = (saved, parts) => [...idsIn(saved).filter(({ id }) => !parts.some((one) => one.id === id)), ...parts];

export const frontOf = (ids, { on }) => ids.find((id) => on.includes(id)) ?? ids[0];

/** @returns {Spot} */
export function spotOf(places, id) {
  const side = PLACES.find((one) => places[one].some((ids) => ids.includes(id)));
  const i = places[side].findIndex((ids) => ids.includes(id));
  return places[side][i].length > 1 ? { side, i, join: true } : places.links.includes(id) ? { side, i, link: true } : { side, i };
}

export const without = (places, id) => ({
  ...places, links: places.links.filter((one) => one !== id), on: places.on.filter((one) => one !== id),
  ...Object.fromEntries(PLACES.map((side) => [side, places[side].map((ids) => ids.filter((one) => one !== id)).filter((ids) => ids.length)])),
});

/** @param {Spot} spot @returns {Places} */
export function moved(places, id, { side, i, join, link }) {
  const next = without(places, id);
  if (join) return { ...next, [side]: next[side].map((ids, at) => at === i ? [...ids, id] : ids) };
  const { links } = next;
  const isLink = side === "left" && (link || i < links.length);
  const at = isLink ? Math.min(i, links.length) : i;
  return { ...next, [side]: next[side].toSpliced(at, 0, [id]), ...(isLink && { links: links.toSpliced(at, 0, id) }) };
}

/** Whether a part can be a tab with others, which are not a link. */
export const joins = (id, ids) => [id, ...ids].every(isList);

/** Every spot that a part can go to, from the top of the left to the end of the right. One that `favors`, for its first page, can go with Favorites. */
export const spotsFor = (places, id, favors = false) => ["left", "right"].flatMap((side) => {
  const { [side]: rest, links } = without(places, id);
  const count = side === "left" ? links.length : -1;
  const over = (i) => i < count ? [{ side, i, link: true }] : i === count ? [{ side, i, link: true }, { side, i }] : [{ side, i }];
  return [...rest.flatMap((ids, i) => [...over(i), ...((i >= count && joins(id, ids)) || (favors && ids.includes("favorites")) ? [{ side, i, join: true }] : [])]), ...over(rest.length)];
});

export const isSame = (a, b) => a.side === b.side && a.i === b.i && Boolean(a.join) === Boolean(b.join) && Boolean(a.link) === Boolean(b.link);

/** What takes a part to a spot. @returns {Change} */
export function changeTo(places, id, { side, i, join, link }) {
  const [near = null] = without(places, id)[side][i] ?? [];
  return join ? { part: id, with: near } : { part: id, side, before: near, ...(link && { link }) };
}

/** Does a change of a person. What a spot was next to can be somewhere else now: a tab goes with it, and the rest to the end of the side. */
export function changed(places, { part, side, before, with: near, link, front, folded, rows }) {
  let next = places;
  if (near !== undefined) {
    const { side: there, i } = spotOf(without(places, part), near);
    next = moved(places, part, { side: there, i, join: true });
  } else if (side) {
    const at = without(places, part)[side].findIndex((ids) => ids.includes(before));
    next = moved(places, part, { side, i: at < 0 ? without(places, part)[side].length : at, link });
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
export function saysOf(places, id, { side, i, join, link }, titleOf) {
  if (side === "hidden") return "hidden";
  const { [side]: rest, links } = without(places, id);
  if (join) return `together with ${titleOf(rest[i][0])}${rest[i].length > 1 ? ` and ${rest[i].length - 1} more` : ""}`;
  if (link && i >= links.length) return `the last link of the ${side} sidebar`;
  if (i < rest.length) return `above ${rest[i].map(titleOf).join(" and ")} in the ${side} sidebar`;
  return rest.length ? `at the end of the ${side} sidebar` : `in the ${side} sidebar`;
}
