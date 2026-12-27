/**
 * The wiki: a page is the channel wiki, or one inside it, and its text is one of its messages, with every version that it had. So there is
 * nothing else to keep: who reads it and who changed it are the ones of the channels.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Fatal, excerptOf, hasAll, mentionsOf, sizesIn, wordsIn } from "guri";
import { linksIn, pageOf, parseMarkdown, plainText } from "guri/ui";

const ROOT = "wiki";
const LATEST = 5;
const KEPT = 20; // some of them can be gone, or not be for that person any more
const nameOf = (path) => path.slice(path.lastIndexOf("/") + 1);
const titleOf = (path) => path === ROOT ? "Wiki" : nameOf(path)[0].toUpperCase() + nameOf(path).slice(1);
/** The text as it is read, in one line and without marks. */
const oneLine = (text) => plainText(text).replace(/\[\[|\]\]/g, "");
/** The person who asks, or the one behind the work of a bot. */
const personOf = ({ tool, starter, person }) => tool ? starter ?? person : person;

/**
 * The pages that somebody can read: a bot, only what everybody who reads its answer could read too. Two with the same name are told apart by where
 * they are. `also` has the other names that go to a page, so no link is lost: the ones that it had, and its own if it was the first one with it.
 * A page whose channel is archived is, with all that is inside it, in `gone`: the id of the one that was archived.
 */
function pagesFor({ guri, tool, bot, channel, ...who }) {
  const seen = tool ? guri.visible(bot, guri.channelPath(channel)) : guri.channels();
  const paths = seen.filter((path) => `${path}/`.startsWith(`${ROOT}/`) && guri.isIn(personOf({ tool, ...who }), path)).sort();
  const pages = paths.map((path) => ({ id: guri.channelId(path), path, title: titleOf(path) }));
  const named = Object.groupBy(pages.toSorted((a, b) => a.id - b.id), ({ path }) => nameOf(path));
  const names = new Map([[ROOT, [""]]]); // of each page, with all the ones that what is above it had
  const archived = new Set(guri.channelRows().filter(({ status }) => status === "archived").map(({ path }) => path));
  return pages.map((page) => {
    const { id, path } = page;
    const parts = path.split("/");
    const out = parts.map((_, i) => parts.slice(0, i + 1).join("/")).find((one) => one !== ROOT && archived.has(one));
    const [first, second] = named[nameOf(path)];
    const was = guri.logOf("channels", id).flatMap((one) => one.was.name ?? []);
    const parent = path.slice(0, path.lastIndexOf("/"));
    const above = parent.slice(ROOT.length + 1);
    const mine = (names.get(parent) ?? [above]).flatMap((one) => [nameOf(path), ...was].map((name) => one ? `${one}/${name}` : name));
    if (path !== ROOT) names.set(path, mine);
    return { ...page, ...(out && { gone: guri.channelId(out) }), link: path === ROOT || !second ? nameOf(path) : [above, nameOf(path)].filter(Boolean).join("/"), also: [...(second && first === page ? [nameOf(path)] : []), ...was, ...(above ? mine : [])] };
  });
}

/** The ones that are not archived, which are the ones that the tree, the searches and the lists have. */
const inUse = (pages) => pages.filter(({ gone }) => !gone);

/** One that they can read, by its id or its path. An archived one is not found by its name. */
function pageFor(channel, who) {
  const pages = pagesFor(who);
  const page = pages.find(({ id, path }) => id === Number(channel) || path === channel) ?? pageOf(inUse(pages), String(channel));
  if (!page) throw new Fatal("there is no page like that", 404);
  return page;
}

const treeOf = (pages, above) => pages.filter(({ path }) => path.startsWith(`${above}/`) && !path.slice(above.length + 1).includes("/"))
  .map(({ id, path, title, link, also }) => ({ name: nameOf(path), title, channel: id, link, also, inside: treeOf(pages, path) }));

/**
 * What a page says: the message that was saved as the page, and below it what was written in the channel later, like the answer of an agent.
 * A command, or what somebody asked an agent there, is not a part, nor what it said when it only gave the work to others. `from` has how many versions that
 * message had and the last message that is in the text, so who saves it goes over nothing that they did not see.
 */
function bodyOf(guri, { id: channel, path }) {
  const messages = guri.find("c.id = ? AND m.content ->> '$.text' <> ''", channel);
  const page = messages.find(({ content }) => content.upto !== undefined);
  const bots = guri.botsIn(path);
  const isPart = ({ id, person, author, content: { text, system, child, first, from } }, i) => id > (page?.content.upto ?? 0) && id !== page?.id && text.trim() && !system && !child && !first && !from
    && !(person ? text.startsWith("/") || mentionsOf(text).some((name) => bots.includes(name)) : messages[i - 1]?.content.child && messages[i - 1].author === author);
  const all = [...(page ? [page] : []), ...messages.filter(isPart)];
  const text = all.map(({ content }) => content.text).join("\n\n");
  const last = all.map(({ author, at, edited }) => ({ author, at, ...edited })).sort((a, b) => b.at - a.at)[0];
  return {
    message: all[0], parts: all, text, images: sizesIn(text, guri.images),
    from: `${all[0] ? all[0].edited?.versions ?? 1 : 0}.${Math.max(0, ...all.map(({ id }) => id))}`, edited: Boolean(all[0]?.edited),
    changed: last && { by: last.author, at: last.at },
  };
}

/** What there is in a text, by its headings. One alone says nothing that the title of the page does not say. */
function outlineOf(text) {
  const headings = parseMarkdown(text).filter(({ type }) => type === "heading");
  const top = Math.min(...headings.map(({ level }) => level));
  return headings.length < 2 ? [] : headings.map(({ level, spans }) => ({ title: spans.map((span) => span.text).join("").replace(/\[\[|\]\]/g, ""), depth: level - top }));
}

/** Only the pages that can have a link: to read what each one says takes a while. */
function linking(guri, pages) {
  const linked = new Set(guri.find(`(c.path = '${ROOT}' OR c.path LIKE '${ROOT}/%') AND m.content ->> '$.text' <> ''`).filter(({ content }) => content.text.includes("[[")).map(({ channel }) => channel));
  return pages.filter(({ id }) => linked.has(id));
}

/** The other pages that name this one, each with the line that does it. */
function linksTo(read, pages, { id }) {
  const isTo = (text) => linksIn(text).some((name) => pageOf(pages, name)?.id === id);
  return read.filter(({ page, text }) => page.id !== id && isTo(text)).map(({ page, text }) => ({ title: page.title, text: oneLine(text.replace(/^ *```[\s\S]*?^ *```/gm, "").split("\n").find(isTo) ?? ""), link: page.link }));
}

/** The pages that have all those words, first the ones that have them in their name. */
export function search({ q }, who) {
  const words = wordsIn(q);
  if (!words.length) return [];
  return inUse(pagesFor(who)).flatMap(({ id: channel, path, title }) => {
    const text = oneLine(bodyOf(who.guri, { id: channel, path }).text);
    if (!hasAll(words, `${path}\n${text}`)) return [];
    return [{ channel, path, title, where: path === ROOT ? "" : titleOf(path.slice(0, path.lastIndexOf("/"))), text: excerptOf(words, text) }];
  }).sort((a, b) => hasAll(words, b.title) - hasAll(words, a.title));
}

/** The pages that each person opened, the last one first: {"emilia": [51, 40]}. */
function openedBy(dir, person, id) {
  const path = join(dir, "wiki.json");
  const all = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  const mine = all[person] ?? [];
  if (id && mine[0] !== id) writeFileSync(path, JSON.stringify({ ...all, [person]: [id, ...mine.filter((one) => one !== id)].slice(0, KEPT) }));
  return mine;
}

/** What goes below the first page: the last pages that the person opened, and the last ones that anybody changed. */
function lately(who, pages) {
  const opened = openedBy(who.dir, who.person).flatMap((id) => pages.find((page) => page.id === id) ?? []);
  const changed = pages.map((page) => ({ page, ...bodyOf(who.guri, page) })).filter((one) => one.changed).sort((a, b) => b.changed.at - a.changed.at);
  return [
    { title: "Opened lately", rows: opened.slice(0, LATEST).map(({ title, link }) => ({ title, link })) },
    { title: "Edited lately", rows: changed.slice(0, LATEST).map(({ page: { title, link }, changed: { by, at } }) => ({ title, text: `by ${by}`, at, link })) },
  ];
}

export async function read({ channel }, { call, ...who }) {
  const { guri } = who;
  const all = pagesFor(who);
  const pages = inUse(all);
  const home = pages.find(({ path }) => path === ROOT);
  const open = all.find(({ id }) => id === Number(channel)) ?? home;
  const { message, parts, changed, ...body } = open ? bodyOf(guri, open) : { text: "", images: {}, from: "0.0", edited: false };
  const isHome = open === home;
  if (!isHome) openedBy(who.dir, who.person, open.id);
  const archived = all.filter((page) => page.gone === page.id).map(({ id, title, link }) => ({ title, link, channel: id })); // by its id: in use, another one can have its name
  const lists = isHome ? [...lately(who, pages.filter((page) => page !== home)), { title: "Archived", rows: archived }] : [{ title: "Links to this page", rows: linksTo(linking(guri, pages).map((page) => ({ page, ...bodyOf(guri, page) })), pages, open) }];
  const children = open ? guri.find("c.id = ? AND m.content ->> '$.child' IS NOT NULL", open.id).map(({ content }) => content.child) : [];
  return {
    kind: "pages", title: "Wiki",
    pages: [{ name: "Home", title: "Wiki", channel: home?.id ?? null, link: ROOT, inside: [] }, ...treeOf(pages, ROOT)],
    page: {
      ...(open?.gone && { archived: open.gone }), channel: open?.id ?? null, name: open && open !== home ? nameOf(open.path) : "Home", title: open?.title ?? "Wiki",
      body: { id: message?.id ?? null, ...body }, changed, outline: outlineOf(body.text), lists: lists.filter(({ rows }) => rows.length),
      chats: children.length ? (await call("GET /channels")).filter(({ id, progress }) => progress && children.includes(id)).map(({ id }) => id) : [],
    },
  };
}

/** For a bot, as a text: a page, or all of them, or the ones that have some words. */
export function look({ channel, q }, who) {
  const { guri } = who;
  if (channel) {
    const page = pageFor(channel, who);
    const { text, from } = bodyOf(guri, page);
    return `${page.gone ? "It is archived.\n" : ""}from: ${from}\n\n${text}`;
  }
  if (q) return search({ q }, who).map(({ path, text }) => `${path}: ${text}`).join("\n") || "There is no page with that.";
  const all = pagesFor(who);
  const archived = all.filter((page) => page.gone === page.id).map(({ path }) => path);
  return [...inUse(all).map(({ path }) => path), ...(archived.length ? [`Archived: ${archived.join(", ")}`] : [])].join("\n") || "There is no page with that.";
}

/** Why an agent cannot write in an archived page, or make one in it. */
const refused = (guri, { gone }) => new Fatal(`the page ${guri.channelPath(gone)} is archived. Bring it back first`, 409);

/** Saves the whole text of a page, over the one that was read with `from`. */
export function save({ channel, text, from = "0.0" }, who) {
  const { guri, bot, tool } = who;
  const [versions, upto] = String(from).split(".").map(Number);
  const person = personOf(who);
  const by = tool ? bot : person;
  if (!channel && !guri.exists(ROOT)) guri.create(ROOT, person);
  const page = pageFor(channel ?? ROOT, who);
  if (page.gone && tool) throw refused(guri, page);
  const { message, parts } = bodyOf(guri, page);
  if (!String(text).trim()) throw new Fatal("text is missing", 400);
  if (message) {
    const seen = parts.filter(({ id }) => id === message.id || id <= upto);
    const whole = guri.edit(message, { text: seen.map(({ content }) => content.text).join("\n\n"), from: versions, by: seen.at(-1).author }); // so what was in more than one message is in its versions too
    const saved = guri.edit(whole, { text: String(text), from: whole.edited?.versions ?? 1, by });
    guri.save({ ...saved, content: { ...saved.content, upto: Math.max(message.id, upto || 0), quiet: true } });
  } else {
    guri.dispatch({ channel: page.id, author: by, content: { text: String(text), upto: 0, quiet: true, ...(tool && { sent: true }) } });
  }
  return tool ? "Saved." : { join: page.id };
}

export function create({ name, inside, text }, who) {
  const { guri, bot, tool } = who;
  const person = personOf(who);
  const home = guri.exists(ROOT) ? guri.join(ROOT, person) : guri.create(ROOT, person);
  const above = guri.channelPath(inside ? guri.enter(inside, person) : home);
  if (!`${above}/`.startsWith(`${ROOT}/`)) throw new Fatal("a page is inside another one", 400);
  const path = `${above}/${String(name).trim().toLowerCase()}`;
  const archived = pagesFor(who).filter(({ gone }) => gone);
  const hidden = archived.find((page) => page.path === path) ?? archived.find((page) => page.path === above);
  if (hidden && tool) throw refused(guri, hidden);
  if (hidden) return { join: guri.join(hidden.path, person) };
  const isThere = guri.exists(path);
  const id = isThere ? guri.join(path, person) : guri.create(path, person, tool ? bot : person);
  if (text && !isThere) save({ channel: id, text }, who);
  return tool ? `The page ${path} ${isThere ? "was already there" : "is made"}.` : { join: id };
}
