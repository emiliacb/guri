/** The links from a text to a page: [[page]], [[page#heading]], [[page#^block]] and [[page#heading|words]], and with a ! before what embeds.js shows. The browser loads this file too. */
import { blockOf, blockText, blocksIn, linkableBlocks, parsePage, withoutIds } from "./blocks.js";
import { inField } from "./editing.js";
import { bare, fold } from "./places.js";
import { line, pageOf, readView } from "./view.js";

const LINK = /!?\[\[([^[\]\n]+)\]\]/;
const EACH = new RegExp(LINK, "g");
const EMBED = /!\[\[([^[\]\n]+)\]\]/;
const CODE_OR_LINK = new RegExp(`(?<!\`)(\`+)(?!\`)[^]*?(?<!\`)\\1(?!\`)|${LINK.source}`, "g");
const MOST = 50; // options at once
const LONGEST = 100; // letters of a block in one
const cut = (text, size) => text.length > size ? `${[...text].slice(0, size).join("").trimEnd()}…` : text;

/**
 * What is between the [[ and the ]] of a link. Without a `name` it is of the page that has it.
 * @returns {{ to: string, name: string, heading: string, words: string }} `to` is where it goes, as it is written, and `words` what is seen
 */
export function linkOf(inside) {
  const bar = inside.indexOf("|");
  const to = (bar < 0 ? inside : inside.slice(0, bar).replace(/\\$/, "")).trim(); // in a table the | has a \ before it
  const [, name, heading = ""] = /^([^#]*)#?(.*)$/.exec(to);
  return { to, name: name.trim(), heading: heading.trim(), words: (bar < 0 ? "" : inside.slice(bar + 1).trim()) || to };
}

/** A text with something in the place of each link, but not in a code. */
export const mapLinks = (text, draw) => text.replace(CODE_OR_LINK, (all, _, inside) => inside === undefined ? all : draw(linkOf(inside)));

/** The links of a text, in their order. */
export function linksIn(text) {
  const links = [];
  if (!text.includes("[[")) return links;
  mapLinks(text, (link) => links.push(link));
  return links;
}

const split = (text, at) => text.split(at).map((part, i) => i % 2 ? linkOf(part) : part).filter(Boolean);
/** A text without code in its pieces, each one a string or a link. */
export const splitLinks = (text) => split(text, LINK);
/** The same, where the other links are in the strings. */
export const splitEmbeds = (text) => split(text, EMBED);

/** A text as it is read, with the words of its links. */
export const withoutLinks = (text) => text.replace(EACH, (_, inside) => linkOf(inside).words);

/** The headings of a text, in their order. The number of each one is its place here, in every screen. */
export const headingsOf = (text) => parsePage(text).filter(({ type }) => type === "heading").map(({ level, spans }) => ({ level, title: withoutLinks(spans.map((span) => span.text).join("")) }));

/** The titles of a text. One alone says nothing that the title of the page does not say. */
export function outlineOf(text) {
  const headings = headingsOf(text);
  return headings.length < 2 ? [] : headings.map(({ title }) => ({ title }));
}

const linkable = (title) => title.replace(/[[\]|#]+/g, " ").replace(/\s+/g, " ").trim(); // so it can be written in a link
const isSame = (one, other) => bare(linkable(one)) === bare(linkable(other));

/** Which one of the headings of a text a link goes to, or -1. */
export const headingAt = (text, heading) => headingsOf(text).findIndex(({ title }) => isSame(title, heading));

/** How many letters are before the line of a heading, where each line break is one. */
export const headingStart = (text, which) => inField(text).split("\n").slice(0, blocksIn(text).filter(({ type }) => type === "heading")[which]?.at ?? 0).reduce((sum, line) => sum + line.length + 1, 0);

/** The id of the block that a link goes to, if what it has after its # is one. */
const blockIdIn = (heading) => heading.startsWith("^") ? heading.slice(1).trim().toLowerCase() : undefined;

/** Where in a text a link goes: `heading <which one>` or `block <id>`. Nothing if it is not there. */
export function placeIn(text, heading) {
  const id = blockIdIn(heading);
  const block = id === undefined ? undefined : blockOf(text, id);
  if (block && block.type !== "heading") return `block ${id}`;
  const at = block ? blocksIn(text).filter(({ type }) => type === "heading").findIndex((one) => one.id === id) : headingAt(text, heading);
  return at < 0 ? undefined : `heading ${at}`;
}

/** The block of a link, or what is under its heading, with it, up to the next one that is as high, and where it is as placeIn() says. Nothing if it is not there. */
export function sectionOf(text, heading) {
  const at = placeIn(text, heading);
  if (!at) return undefined;
  const id = blockIdIn(heading);
  if (id !== undefined) return { at, text: blockText(text, blockOf(text, id)) };
  const levels = headingsOf(text);
  const starts = blocksIn(text).filter(({ type }) => type === "heading");
  const which = Number(at.slice("heading ".length));
  const end = starts.find((_, i) => i > which && levels[i].level <= levels[which].level)?.at;
  return { at, text: withoutIds(text).split("\n").slice(starts[which].at, end).join("\n").trimEnd() };
}

/** The path of the view that has the pages, if a plugin has one. */
export const pagesPath = (app) => app.views().find(({ kind }) => kind === "pages")?.path;

/** What a view of pages asks for each thing that is done with them, as `paths` of a Path says it. */
export const pathsOf = (app, path = pagesPath(app)) => app.views().find((view) => view.path === path)?.paths ?? {};

/** The pages that a link can go to, or nothing until they arrive. */
export function pagesOf(app) {
  const { list } = pathsOf(app);
  return list && app.view(list, true).pages;
}

/** Whether a link goes to a page that is not there. Until the `pages` arrive nobody knows. */
export const isMissing = (pages, { name }) => Boolean(name && pages && !pageOf(pages, name));
export const MISSING = "There is no page with this name. A click makes it";
/** Where the links of a text go that have no page, each with what is said of it, as Rubric takes them. */
export const missingIn = (pages, text) => new Map(linksIn(text).filter((link) => isMissing(pages, link)).map(({ to }) => [to, MISSING]));

const PATH = "/links/find?q=";
/** The plugin of Rubric that completes them. What it asks for never leaves the screen, which gives it what completeLink() says. */
export const LINKS = { name: "links", address: "/links", complete: [{ starts: "[[", ends: "]]", route: "GET /find?q=" }] };
/** The words that it asks for, or nothing if the path is of another plugin. */
export const wordsAsked = (path) => path.startsWith(PATH) ? decodeURIComponent(path.slice(PATH.length)) : undefined;

const MARK = `${LINKS.address}/mark?block=`;

/** Writes the id of a block that was chosen, if the path is what its option had in `post`. @returns {Promise<{}> | undefined} */
export function markChosen(app, path) {
  if (!path?.startsWith(MARK)) return undefined;
  return app.call(pathsOf(app).mark, JSON.parse(decodeURIComponent(path.slice(MARK.length)))).then(() => ({}), ({ message }) => {
    app.state.notice = `The link goes to no block: ${message}`;
    app.onChange();
    return {};
  });
}

const known = new WeakMap(); // by app, the text of the page whose headings were asked for last, while they are

/** @returns {Promise<string>} */
function textOf(app, path, of) {
  if (known.get(app)?.of !== of) known.set(app, { of, text: app.call(path, { of }).then(({ text }) => text) });
  return known.get(app).text;
}

/**
 * What completes the words of a link up to the cursor: the pages, or the headings of one after its #, or its blocks after #^. One without an id has in `post` what writes it, for when it is chosen. After the | there is nothing to choose, and it says what is written there.
 * @returns {Promise<{ options: { title: string, text: string, insert: string, post?: string }[], help?: string } | { title: string, text: string }>} as Rubric takes it
 */
export async function completeLink(app, words) {
  const { list } = pathsOf(app);
  if (!words.includes("#") || words.includes("|")) known.delete(app);
  if (!list) return { options: [] };
  const { name, heading } = linkOf(words);
  const pages = pagesOf(app) ?? readView(await app.call(list)).pages;
  const page = name ? pageOf(pages, name) : pages.find(({ channel }) => channel === app.state.channel);
  if (words.includes("|")) return page ? { title: "Text shown", text: page.title } : { options: [] };
  if (words.includes("#")) {
    if (!page) return { options: [] };
    const said = await textOf(app, list, page.channel);
    const id = blockIdIn(heading);
    if (id !== undefined) return { help: "| for the text that is shown", options: linkableBlocks(said).map((block) => ({ ...block, title: cut(withoutLinks(line(block.text)), LONGEST) || block.id })).filter((block) => block.id.startsWith(id) || bare(block.text).includes(bare(id)))
      .slice(0, MOST).map(({ id: to, title, mark }) => ({ title, text: page.title, insert: `${name}#^${to}`, ...(mark && { post: MARK + encodeURIComponent(JSON.stringify({ channel: page.channel, ...mark })) }) })) };
    const headings = headingsOf(said);
    return { help: "| for the text that is shown", options: headings.map(({ title }) => linkable(title)).filter((title) => title && bare(title).includes(bare(heading)))
      .slice(0, MOST).map((title) => ({ title, text: page.title, insert: `${name}#${title}` })) };
  }
  return { help: "# for a heading, #^ for a block, | for the text that is shown", options: pages.filter(({ title, link }) => [title, link].some((one) => bare(one).includes(bare(name)))).slice(0, MOST)
    .map(({ title, link, where }) => ({ title, text: where, insert: fold(title) === fold(link) ? title : link })) };
}

/** The same for a screen that draws them itself: what it returns gives the last ones that arrived, and draws again with the next. */
export function createLinkWords(app, redraw) {
  let asked = {};
  let options = [];

  return (words) => {
    const { channel } = app.state; // a link without a page is of the one that is open
    if (words === asked.words && channel === asked.channel) return options;
    if (words === undefined || channel !== asked.channel) options = [];
    const now = asked = { words, channel };
    if (words !== undefined) void completeLink(app, words).catch(() => ({})).then((found) => {
      if (asked !== now) return;
      options = found.options ?? [];
      redraw();
    });
    return options;
  };
}
