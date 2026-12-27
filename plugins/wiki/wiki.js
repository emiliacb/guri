/**
 * The wiki: a page is the channel wiki, or one inside it, and its text is one of its messages, with every version that it had. So there is
 * nothing else to keep: who reads it and who changed it are the ones of the channels.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Fatal, excerptOf, hasAll, mentionsOf, wordsIn } from "guri";
import { linksIn, pageOf, parseMarkdown, plainText } from "guri/ui";

const ROOT = "wiki";
const LATEST = 5;
const KEPT = 20; // some of them can be gone, or not be for that person any more
const nameOf = (path) => path.slice(path.lastIndexOf("/") + 1);
const titleOf = (path) => path === ROOT ? "Wiki" : nameOf(path)[0].toUpperCase() + nameOf(path).slice(1);
/** The text as it is read, in one line and without marks. */
const oneLine = (text) => plainText(text).replace(/\[\[|\]\]/g, "");

/**
 * The pages that who asks can read, as guri gives their channels. Two with the same name are told apart by where
 * they are. `also` has the other names that go to a page, so no link is lost: the ones that it had, and its own if it was the first one with it.
 */
async function pagesFor({ call }) {
  const pages = (await call("own/read")).map((one) => ({ ...one, title: titleOf(one.path) }));
  const named = Object.groupBy(pages.toSorted((a, b) => a.id - b.id), ({ path }) => nameOf(path));
  const names = new Map([[ROOT, [""]]]); // of each page, with all the ones that what is above it had
  return pages.map((page) => {
    const { id, path } = page;
    const [first, second] = named[nameOf(path)];
    const { was } = page;
    const parent = path.slice(0, path.lastIndexOf("/"));
    const above = parent.slice(ROOT.length + 1);
    const mine = (names.get(parent) ?? [above]).flatMap((one) => [nameOf(path), ...was].map((name) => one ? `${one}/${name}` : name));
    if (path !== ROOT) names.set(path, mine);
    return { ...page, link: path === ROOT || !second ? nameOf(path) : [above, nameOf(path)].filter(Boolean).join("/"), also: [...(second && first === page ? [nameOf(path)] : []), ...was, ...(above ? mine : [])] };
  });
}

/** One that they can read, by its id or its path. */
async function pageFor(channel, who) {
  const pages = await pagesFor(who);
  const page = pages.find(({ id, path }) => id === Number(channel) || path === channel) ?? pageOf(pages, String(channel));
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
function bodyOf({ messages, bots }) {
  const page = messages.find(({ content }) => content.upto !== undefined);
  const isPart = ({ id, person, author, content: { text, system, child, first, from } }, i) => id > (page?.content.upto ?? 0) && id !== page?.id && text.trim() && !system && !child && !first && !from
    && !(person ? text.startsWith("/") || mentionsOf(text).some((name) => bots.includes(name)) : messages[i - 1]?.content.child && messages[i - 1].author === author);
  const all = [...(page ? [page] : []), ...messages.filter(isPart)];
  const text = all.map(({ content }) => content.text).join("\n\n");
  const last = all.map(({ author, at, edited }) => ({ author, at, ...edited })).sort((a, b) => b.at - a.at)[0];
  return {
    message: all[0], parts: all, text, images: Object.assign({}, ...all.map(({ images }) => images)),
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
const linking = (pages) => pages.filter(({ messages }) => messages.some(({ content }) => content.text.includes("[[")));

/** The other pages that name this one, each with the line that does it. */
function linksTo(read, pages, { id }) {
  const isTo = (text) => linksIn(text).some((name) => pageOf(pages, name)?.id === id);
  return read.filter(({ page, text }) => page.id !== id && isTo(text)).map(({ page, text }) => ({ title: page.title, text: oneLine(text.replace(/^ *```[\s\S]*?^ *```/gm, "").split("\n").find(isTo) ?? ""), link: page.link }));
}

/** The pages that have all those words, first the ones that have them in their name. */
export async function search({ q }, who) {
  const words = wordsIn(q);
  if (!words.length) return [];
  return (await pagesFor(who)).flatMap((page) => {
    const { id: channel, path, title } = page;
    const text = oneLine(bodyOf(page).text);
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
  const changed = pages.map((page) => ({ page, ...bodyOf(page) })).filter((one) => one.changed).sort((a, b) => b.changed.at - a.changed.at);
  return [
    { title: "Opened lately", rows: opened.slice(0, LATEST).map(({ title, link }) => ({ title, link })) },
    { title: "Edited lately", rows: changed.slice(0, LATEST).map(({ page: { title, link }, changed: { by, at } }) => ({ title, text: `by ${by}`, at, link })) },
  ];
}

export async function read({ channel }, who) {
  const { call } = who;
  const pages = await pagesFor(who);
  const home = pages.find(({ path }) => path === ROOT);
  const open = pages.find(({ id }) => id === Number(channel)) ?? home;
  const { message, parts, changed, ...body } = open ? bodyOf(open) : { text: "", images: {}, from: "0.0", edited: false };
  const isHome = open === home;
  if (!isHome) openedBy(who.dir, who.person, open.id);
  const lists = isHome ? lately(who, pages.filter((page) => page !== home)) : [{ title: "Links to this page", rows: linksTo(linking(pages).map((page) => ({ page, ...bodyOf(page) })), pages, open) }];
  const children = open?.messages.flatMap(({ content }) => content.child ?? []) ?? [];
  return {
    kind: "pages", title: "Wiki",
    pages: [{ name: "Home", title: "Wiki", channel: home?.id ?? null, link: ROOT, inside: [] }, ...treeOf(pages, ROOT)],
    page: {
      channel: open?.id ?? null, name: open && open !== home ? nameOf(open.path) : "Home", title: open?.title ?? "Wiki",
      body: { id: message?.id ?? null, ...body }, changed, outline: outlineOf(body.text), lists: lists.filter(({ rows }) => rows.length),
      chats: children.length ? (await call("GET /channels")).filter(({ id, progress }) => progress && children.includes(id)).map(({ id }) => id) : [],
    },
  };
}

/** For a bot, as a text: a page, or all of them, or the ones that have some words. */
export async function look({ channel, q }, who) {
  if (channel) {
    const { text, from } = bodyOf(await pageFor(channel, who));
    return `from: ${from}\n\n${text}`;
  }
  const found = q ? (await search({ q }, who)).map(({ path, text }) => `${path}: ${text}`) : (await pagesFor(who)).map(({ path }) => path);
  return found.join("\n") || "There is no page with that.";
}

/** Saves the whole text of a page, over the one that was read with `from`. */
export async function save({ channel, text, from = "0.0" }, who) {
  const [versions, upto = 0] = String(from).split(".").map(Number);
  if (!channel) await who.call("own/open");
  const page = await pageFor(channel ?? ROOT, who);
  const { message, parts } = bodyOf(page);
  if (!String(text).trim()) throw new Fatal("text is missing", 400);
  const seen = message ? parts.filter(({ id }) => id === message.id || id <= upto) : [];
  await who.call("own/keep", { channel: page.id, text: String(text), parts: seen.map(({ id }) => id), versions, upto });
  return who.tool ? "Saved." : { join: page.id };
}

export async function create({ name, inside, text }, who) {
  const { id, path, made } = await who.call("own/open", { name, inside });
  if (text && made) await save({ channel: id, text }, who);
  return who.tool ? `The page ${path} ${made ? "is made" : "was already there"}.` : { join: id };
}
