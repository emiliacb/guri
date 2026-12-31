/** What a plugin.json can say. The gateway reads it with its own code, so a value of another type could end it: with this, only that plugin is left out. */
import { Fatal } from "./db.js";

const isText = (value) => typeof value === "string";
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasTexts = (value) => isObject(value) && Object.values(value).every(isText);
const TYPES = [
  ["a list of texts", (value) => Array.isArray(value) && value.every((one) => isText(one) && one), ["fields", "models", "needs", "params", "secrets", "texts", "uses"]],
  ["a list of objects", (value) => Array.isArray(value) && value.every(isObject), ["adds"]],
  ["a list", Array.isArray, ["options"]], // settings.js says which one of them is wrong, and shows the rest
  ["true or false", (value) => typeof value === "boolean", ["chats", "owner", "previews"]],
  ["a number", Number.isFinite, ["hours", "order"]],
  ["an object of texts", hasTexts, ["here", "paths"]],
  ["an object of texts, with a name", (value) => hasTexts(value) && value.name, ["key"]],
  ["an object", isObject, ["program"]],
];
const KINDS = Object.fromEntries(TYPES.flatMap(([kind, isRight, names]) => names.map((name) => [name, [kind, isRight]])));

/** Throws if one of the facts is of another type. The ones that are not in the table are texts. */
function check(where, facts) {
  for (const [name, value] of Object.entries(facts)) {
    const [kind, isRight] = KINDS[name] ?? ["a text", isText];
    if (!isRight(value)) throw new Fatal(`the "${name}" of ${where} has to be ${kind}`);
  }
}

/** What a request has to look like to be a path that is a route. */
export function routeOf(path) {
  try {
    return new RegExp(`^${path.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`);
  } catch { throw new Fatal(`${path} has to have a name of its own after each colon, with letters`); }
}

/** @returns {{ about: any, paths: [string, { function?: string, [fact: string]: any }][] }} what a plugin.json says, checked */
export function readManifest(manifest) {
  if (!isObject(manifest)) throw new Fatal("it has to be an object");
  const { about = {}, ...rest } = manifest;
  if (!isObject(about)) throw new Fatal('its "about" has to be an object');
  check("its about", about);
  const paths = Object.entries(rest).map(([path, one]) => {
    const facts = isText(one) ? { function: one } : one;
    if (!isObject(facts) || !(facts.function || facts.help)) throw new Fatal(`"${path}" has to be a path with the name of the function that does it`);
    check(path, facts);
    routeOf(path);
    return [path, facts];
  });
  return { about, paths };
}
