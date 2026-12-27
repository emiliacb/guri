/** What ![[page]] and ![[page#heading]] show of a page inside of a text, as every screen has it. The browser loads this file too. */
import { pagesOf, pagesPath, sectionOf } from "./links.js";
import { pageOf } from "./view.js";

const PATH = "/embeds/page?of=";
/** The plugin of Rubric that asks for them, before the one of the previews, whose ones start the same. The screen draws them. */
export const EMBEDS = { name: "embeds", address: "/embeds", card: [{ starts: "![[", route: "GET /page?of=" }] };
/** What is between the [[ and the ]] of the one that it asks for, or nothing if the path is of another plugin. */
export const embedAsked = (path) => path.startsWith(PATH) ? decodeURIComponent(path.slice(PATH.length)) : undefined;

const MOST = 100; // pages in one, because some that show each other can have more than anybody would read
const known = new WeakMap(); // by app

function storeOf(app) {
  if (!known.has(app)) known.set(app, { version: 0, bodies: new Map(), asked: new Set(), pages: undefined });
  return known.get(app);
}

function ask(app, of) {
  const store = storeOf(app);
  const { asked, bodies } = store;
  if (asked.has(of)) return;
  asked.add(of);
  app.call(`${pagesPath(app)}/pages`, { of }).then(({ text, images }) => ({ text, images }), () => null).then((body) => {
    if (store.asked !== asked || JSON.stringify(body) === JSON.stringify(bodies.get(of))) return;
    bodies.set(of, body);
    store.version++;
    app.onChange();
  });
}

/** When the pages change, all that is shown is asked for again: a screen draws a text again only if it has something else. */
function renew(app) {
  const store = storeOf(app);
  const pages = pagesOf(app);
  if (!pages || store.pages === pages) return;
  const { asked } = store;
  Object.assign(store, { pages, asked: new Set() });
  for (const of of asked) ask(app, of);
}

/** What a page says, or undefined until it arrives, and null for who cannot read it. */
function bodyOf(app, of) {
  renew(app);
  ask(app, of);
  return storeOf(app).bodies.get(of);
}

/** Another one each time that what they show changes. */
export function embedsVersion(app) {
  renew(app);
  return storeOf(app).version;
}

/** The images of all that they show. */
export const embeddedImages = (app) => [...storeOf(app).bodies.values()].flatMap((body) => Object.keys(body?.images ?? {}));

/**
 * What a link with a ! before shows. With `isLink` it is only a link: it is inside of itself, or too many are.
 * @typedef {{ isLink: true } | { isMissing: true } | { title: string, text?: string, images?: any, inside?: Embeds }} Embed without a `text` until it arrives, and the `title` is empty for a part of a page, which has its heading
 * @typedef {{ own: (link: any) => any, find: (link: any) => Embed }} Embeds of one text: own() gives a link as it is written out of there, and `inside` is for the text of the one that was found
 */

/** @param {any} app @param {{ inPage?: boolean }} [where] whether the text is of the page that is open, or a message @returns {Embeds} */
export function embedsOf(app, { inPage = false } = {}) {
  /** The `chain` has what it is inside of, and `page` is the one that has the text, if it is not the open one. */
  const inside = (chain, page, left) => ({
    own: (link) => page && !link.name ? { ...link, name: page.link, to: page.link + link.to } : link,
    find({ name, heading }) {
      if (!pagesPath(app)) return { isLink: true };
      const pages = pagesOf(app);
      if (!pages) return { title: "" };
      const found = name ? pageOf(pages, name) : page ?? pages.find(({ channel }) => channel === app.state.channel);
      const body = found?.channel === null ? { text: "" } : found && bodyOf(app, found.channel);
      if (found && body === undefined) return { title: heading ? "" : found.title };
      const part = !body ? undefined : heading ? sectionOf(body.text, heading) : { at: "", text: body.text };
      if (!part) return { isMissing: true };
      const key = `${found.channel}#${part.at}`;
      const rest = left ?? { count: MOST };
      if (chain.includes(key) || rest.count-- <= 0) return { isLink: true };
      return { title: heading ? "" : found.title, text: part.text, images: body.images, inside: inside([...chain, key], found, rest) };
    },
  });
  return inside(inPage ? [`${app.state.channel}#`] : []);
}
