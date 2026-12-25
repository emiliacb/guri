/**
 * The wiki: a page is the channel wiki, or one inside it, and its parts are its messages, in order. So there is nothing else to keep: who
 * reads it, who changed it and its versions are the ones of the channels.
 */
import { Fatal, mentionsOf } from "guri";

const ROOT = "wiki";
const titleOf = (name) => name[0].toUpperCase() + name.slice(1);

/** The pages inside a path. Two with the same name are told apart by where they are. */
function treeOf(channels, above) {
  const nameOf = (path) => path.slice(path.lastIndexOf("/") + 1);
  return channels.filter(({ path }) => path.startsWith(`${above}/`) && !path.slice(above.length + 1).includes("/")).map(({ id, path }) => {
    const name = nameOf(path);
    const isOnly = channels.filter((one) => nameOf(one.path) === name).length === 1;
    return { name, title: titleOf(name), channel: id, link: isOnly ? name : path.slice(ROOT.length + 1), inside: treeOf(channels, path) };
  });
}

/** Everything that was written in a channel, which GET /messages gives by parts. */
async function messagesOf(channel, call) {
  const all = [];
  for (let more = [1]; more.length;) {
    more = await call("GET /messages", { channel, before: all[0]?.id });
    all.unshift(...more);
  }
  return all;
}

/** Without what somebody asked an agent there, and what the agent said when it only gave the work to others. That it could not finish is there until something else is written. */
function partsOf(messages, bots) {
  const isPart = ({ person, author, content: { text, system, child, first, ended } }, i, all) => text.trim() && !system && !child && !first && !ended
    && !(person ? mentionsOf(text).some((name) => bots.has(name)) : all[i - 1]?.content.child && all[i - 1].author === author);
  const gaveUp = ({ content: { system, failed, by } }, i) => system && failed && !by && i === messages.length - 1;
  return messages.filter((...one) => isPart(...one) || gaveUp(...one));
}

export async function read({ channel }, { call }) {
  const all = await call("GET /channels");
  const channels = all.filter(({ path }) => `${path}/`.startsWith(`${ROOT}/`));
  const home = channels.find(({ path }) => path === ROOT);
  const open = channels.find(({ id }) => id === Number(channel)) ?? home;
  const messages = open ? await messagesOf(open.id, call) : [];
  const bots = new Set((await call("GET /agents")).filter(({ model }) => model).map(({ name }) => name));
  const tasks = new Set(all.filter(({ task }) => task).map(({ id }) => id));
  const name = open && open !== home ? open.path.slice(open.path.lastIndexOf("/") + 1) : "Home";
  return {
    kind: "pages", title: "Wiki",
    pages: [{ name: "Home", title: "Wiki", channel: home?.id ?? null, link: ROOT, inside: [] }, ...treeOf(channels, ROOT)],
    page: { channel: open?.id ?? null, name, title: open === home ? "Wiki" : titleOf(name), parts: partsOf(messages, bots), tasks: messages.map(({ content }) => content.child).filter((id) => tasks.has(id)) },
  };
}

export function create({ name, inside }, { guri, bot, tool, person, starter }) {
  const who = starter ?? person;
  const home = guri.exists(ROOT) ? guri.join(ROOT, who) : guri.create(ROOT, who);
  const above = guri.channelPath(inside ? guri.enter(inside, who) : home);
  if (!`${above}/`.startsWith(`${ROOT}/`)) throw new Fatal("a page is inside another one", 400);
  const path = `${above}/${String(name).trim().toLowerCase()}`;
  const id = guri.exists(path) ? guri.join(path, who) : guri.create(path, who, tool ? bot : who);
  return tool ? `The page is the channel ${path}.` : { join: id };
}
