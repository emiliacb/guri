/** What ![[page]], ![[page#heading]] and ![[page#^block]] show of a page inside of a text, as every screen has it. The browser loads this file too. */
import { withoutIds } from "./blocks.js";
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
  if (!known.has(app)) known.set(app, { version: 0, bodies: new Map(), asked: new Map() });
  return known.get(app);
}

/** `asked` has the version of each page that was asked for, without one if it could not arrive, so the next draw asks again. A body is null for who cannot read it. */
function ask(app, { channel, version = "" }) {
  const store = storeOf(app);
  const { asked, bodies } = store;
  if (asked.get(channel) === version) return;
  asked.set(channel, version);
  app.call(`${pagesPath(app)}/pages`, { of: channel }).then(({ text, images }) => ({ text, images }), ({ status }) => status === 404 ? null : undefined).then((body) => {
    if (asked.get(channel) !== version) return; // a newer one was asked for
    if (body === undefined) return void asked.set(channel, undefined);
    if (JSON.stringify(body) === JSON.stringify(bodies.get(channel))) return;
    bodies.set(channel, body);
    store.version++;
    app.onChange();
  });
}

/** What a page says, or undefined until it arrives. */
function bodyOf(app, page) {
  ask(app, page);
  return storeOf(app).bodies.get(page.channel);
}

/** Another one each time that what they show changes. A screen draws a text again only then, so the pages that changed are asked for here. */
export function embedsVersion(app) {
  const store = storeOf(app);
  const pages = store.asked.size ? pagesOf(app) : undefined;
  for (const channel of pages ? store.asked.keys() : []) {
    const page = pages.find((one) => one.channel === channel);
    if (page) ask(app, page);
    else {
      store.asked.delete(channel);
      if (store.bodies.delete(channel)) store.version++;
    }
  }
  return store.version;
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
      const body = found?.channel === null ? { text: "" } : found && bodyOf(app, found);
      if (found && body === undefined) return { title: heading ? "" : found.title };
      const part = !body ? undefined : heading ? sectionOf(body.text, heading) : { at: "", text: withoutIds(body.text) };
      if (!part) return { isMissing: true };
      const key = `${found.channel}#${part.at}`;
      const rest = left ?? { count: MOST };
      if (chain.includes(key) || rest.count-- <= 0) return { isLink: true };
      return { title: heading ? "" : found.title, text: part.text, images: body.images, inside: inside([...chain, key], found, rest) };
    },
  });
  return inside(inPage ? [`${app.state.channel}#`] : []);
}
