/** The conversation: its messages, and what the agent that answers does now. */
import { answersOf, blocksOf, canEdit, canKeep, dayName, isAgent, machineLines, previewOf, threadOf, when, withChats, workTexts, writtenBy } from "guri/ui";
import { CORNER, around, avatar, button, col, dot, icon, iconButton, part, quietLink, quoteNode, row, text } from "./elements.js";
import { markdownNodes } from "./markdown.js";
import { chatsNode } from "./chats.js";

export const WIDE = 760;
export const WORDS = 46; // how far from the left line of the column its texts begin, as --words in the page
/** That line, in what is this wide. */
export const insetOf = (room) => Math.max(20, (room - WIDE) / 2);
export const PAGE = 150; // how many messages are drawn, and how many more when the person gets near the first one

const clock = (at) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

const line = (words, key) => row({ key, wide: true, gap: 12, pt: 20 }, col({ grow: 1, h: 1, fill: "line" }), text(words, { size: 12, weight: 500, color: "quiet" }), col({ grow: 1, h: 1, fill: "line" }));

/** The picture or the name of who wrote, which opens their profile. */
const faceNode = (key, name, node) => row({ key, role: "button", label: `Profile of ${name}`, radius: CORNER.medium, do: ["center", "profile", name] }, node);

/** The place of who writes, and what goes at its right. */
const block = (key, chosen, label, side, ...body) => row({ key, middle: false, gap: 12, wide: true, group: true, chosen, role: "article", label }, col({ w: 34 }, side), col({ grow: 1, basis: 0, shrink: true }, body));

/** A channel that somebody opened from here. */
function cardNode(app, { id, name, status, count, last }, { who, opened, author, text: words }, picked) {
  const work = app.work(id);
  const said = count - opened; // what opened the ones inside is not a message of anybody
  const below = work ? `${work.bot} is working` : author ? `${author}: ${words}` : !said && "Nobody wrote yet";
  return col({ h: 46.25, wide: true }, row({ key: `card ${id}`, pin: [-5, null, null, 0], h: 56.25, maxw: 540, gap: 10, pr: 10, radius: CORNER.large, ring: picked, hover: "hover", role: "button", label: name, do: ["go", id] },
    col({ tall: true, pt: 7, pl: 4 }, icon("elbow", { color: "strong" })),
    col({ gap: 1, shrink: true }, row({ gap: 8 }, text(name.split("/").at(-1), { weight: 650, cut: true, shrink: true }), who.length > 0 && col({ w: 4 + 14 * who.length, h: 18 }, who.map((one, i) => row({ pin: [-2, null, null, 14 * i - 2], pad: 2, ...(isAgent(app, one) ? { radius: 18 * CORNER.avatar + 2 } : { radius: 11, round: true }), fill: "back" }, avatar(app, one, 18)))),
      said > 0 && text(`${said} message${said === 1 ? "" : "s"} · ${when(last)}`, { size: 12, tabular: true, color: "quiet", cut: true, shrink: true }), status && row({ px: 6, radius: CORNER.mark, fill: "hover" }, text(status, { size: 12, color: "quiet" }))),
      below && row({ gap: 7 }, work && dot("good", { pulse: true }), text(below, { size: 13.5, color: "quiet", cut: true, shrink: true }))),
    row({ pl: 8 }, icon("chevron-right", { size: 15 }))));
}

const isAsked = ({ person, content }) => person && !content.child;

/** How one that stays looks when it is small: its name and the first line of what it says, as high as in the page, and where a click takes. */
function staying(app, { id, author, at, waiting, content: { text: said, images, sticker, quote } }, again, top) {
  const [first = images?.length ? "[image]" : sticker ? "[sticker]" : "", ...rest] = said.split("\n").filter((line) => !line.trimStart().startsWith("```")).map(previewOf).filter(Boolean);
  const pt = again ? 10 : 14, small = pt + 52.5; // its name, one line and 10 under it, as turns.js measures it
  const face = col({ wide: true, h: small, pt, fill: "back", sides: [0, 0, 1, 0], role: "button", label: `${author}: ${said}`, key: `small ${id}` },
    row({ wide: true, gap: 12, middle: false, ...(waiting && { opacity: 0.55 }) }, col({ w: 34 }, avatar(app, author, 34)), col({ grow: 1, basis: 0, shrink: true },
      row({ gap: 8, baseline: true, middle: false }, text(author, { size: 15, line: 20.25, weight: 600 }), text(clock(at), { size: 12, line: 16.2, tabular: true, color: "quiet" })),
      row({ gap: 2, middle: false }, text(first, { size: 15, line: 22.5, cut: true, shrink: true }), rest.length > 0 && text("…", { size: 15, line: 22.5, color: "quiet" })))));
  // What has something before its first line cannot hold where it is and end as the small one.
  return { small, top, face, do: ["center message", id], swaps: Boolean(again || quote || images?.length || sticker || /^\s*(```|\||#|>|[-*] |\d+\. )/.test(said)) };
}

function messageNode(app, message, again, { picked, chosen, edits, peek, chats, top, busyWith }) {
  const { id, person, author, at, thread, content: { system, child, text: said, images, sticker, quote } } = message;
  const key = `message ${id}`;
  const alone = system && !person;
  const ring = key === chosen && !edits.isOn(message) && around(7, CORNER.medium);
  const quoted = quote && row({ maxw: 600, pt: 2, pb: 3 }, quoteNode(quote, quote.channel ? { key: `quoted ${id}`, role: "button", label: `Go to what ${author} quotes`, do: ["find", quote.id, quote.channel] } : {}));
  const change = canEdit(message) && iconButton("edit", `Change what ${author === app.state.person ? "you" : author} wrote`, ["edit", "start", id], { size: 14, w: 26, h: 26, fill: "back", key: `change ${id}` });
  const keeps = canKeep(app, message) && iconButton("plus", "Save this sticker", ["center", "follow", key, "s"], { size: 16, w: 26, h: 26, fill: "back", key: `keep ${id}`, help: "Save sticker" });
  const startsWithCode = again && said?.trimStart().startsWith("```"); // its button to copy would be below these
  const acts = row({ pin: [startsWithCode ? -22 : -4, 0, null, null], hovered: true }, iconButton("reply", "Quote", ["answer", id, "q"], { size: 14, w: 26, h: 26, fill: "back", key: `quote ${id}`, help: "Quote" }), iconButton("message", "Thread", ["answer", id, "t"], { size: 14, w: 26, h: 26, fill: "back", key: `thread ${id}`, help: "Thread" }), change, keeps);
  // Gray until it is read.
  const faded = (node) => message.waiting && node ? { ...node, opacity: 0.55 } : node;
  const act = (image, label, edited) => iconButton(image, label, ["take", id, edited], { size: 14, w: 26, h: 26, fill: "back", key: `${label} ${id}`, help: label });
  const taking = message.waiting && row({ pin: [startsWithCode ? -22 : -4, 0, null, null], hovered: true }, author === app.state.person ? [act("edit", "Edit", true), act("x", "Remove", false)] : change);
  const waits = message.waiting && `Waits, ${author}: ${said}`; // the gray says it only to who sees
  const where = message.waiting && !app.work(app.state.channel) && busyWith(message);
  const words = chats ? [chats] : child ? [cardNode(app, child, peek(child), id === picked)] : edits.formOf(message) ?? [
    quoted, col({ wide: true, gap: 8 }, markdownNodes(app, { text: said?.trim() ? said : "(no reply)", images, sticker }, key).map((node) => alone && node.t === "text" ? { ...node, size: 14, line: 21, color: "quiet" } : node)), message.edited && row({ pt: 3.5, pb: 1 }, edits.linkOf(message)), thread && row({ pt: 3, gap: 5 }, icon("message", { size: 13, color: "quiet" }), quietLink(answersOf(thread), ["answer", id, "t"], 13, { key: `answers ${id}` })), where && text(where, { size: 12, color: "quiet" }),
  ].map(faded).concat(taking || acts);
  const asked = isAsked(message); // apart from what is before, edited or not: else it is mounted again
  const passes = { asked, ...(asked && !edits.isOn(message) && { stays: staying(app, message, again, top) }) };
  if (again) return col({ pt: 10, wide: true, key: `around ${key}`, ...passes }, block(key, key === chosen, waits, faded(text(clock(at), { size: 11, line: 23, tabular: true, color: "quiet", hovered: true, help: new Date(at).toLocaleString("en-GB") })), ring, words));
  return col({ pt: 14, wide: true, key: `around ${key}`, ...passes }, block(key, key === chosen, waits, alone ? undefined : faded(faceNode(`face ${id}`, author, avatar(app, author, 34))), ring,
    faded(row({ gap: 8, baseline: true, middle: false }, alone ? text("guri", { size: 14, line: 18.9, weight: 500, color: "quiet" }) : faceNode(`name ${id}`, author, text(author, { size: 15, line: 20.25, weight: 600 })), text(clock(at), { size: 12, line: 16.2, tabular: true, color: "quiet", help: new Date(at).toLocaleString("en-GB") }), writtenBy(message) && text(writtenBy(message), { size: 12, line: 16.2, color: "quiet" }))), words));
}

/** What the agent does now, which changes each second, apart from the conversation. */
export function workTree(work, ms) {
  if (!work) return undefined;
  const [doing, long] = workTexts(work, ms);
  return row({ gap: 8, h: 28, role: "status" }, dot("good", { pulse: true, w: 8, h: 8 }), text(doing), long && text(long, { tabular: true, color: "quiet" }),
    button("Stop", ["stop"], "", { small: true, ink: "quiet", icon: "stop", key: "stop the work" }));
}

const quietOf = (app) => app.work(app.state.channel) ? [] : machineLines(app.machines(app.state.channel));

/** What the computers of the agents do while nobody works, apart as well: some lines count the seconds. */
export const machinesTree = (app) => col({ gap: 4, wide: true, pt: 14, pl: WORDS, role: "status" }, quietOf(app).map(({ text: said }) => text(said, { size: 13, color: "quiet", wrap: true })));

/** What to do where there is nothing to read. */
function emptyNode(app) {
  const { state } = app;
  const name = app.placeName(state.channel);
  const who = name.startsWith("@") && name.slice(1).split("/")[0];
  const { progress } = app.places().find(({ id }) => id === state.channel) ?? {};
  const page = (lead, title, about, ...choices) => col({ grow: 1, wide: true, middle: true, center: true, gap: 6, py: 20 }, lead, text(title, { size: 17, weight: 600, track: -0.01 }), about && text(about, { color: "quiet", wrap: true, mid: true, maxw: 370 }), choices.length > 0 && row({ gap: 8, pt: 14, flow: true, center: true }, choices));
  const say = (words) => button(words, ["say", words]);
  if (app.isOpenRow) return page(undefined, "Nothing was written yet", "");
  if (progress) return page(avatar(app, progress.agent, 34), name.split("/").at(-1), `Here you see how ${progress.agent} works on this goal.\nWhat you write below, it reads.`);
  if (who) return page(avatar(app, who, 34), name.slice(1), isAgent(app, who) ? "" : "Only the two of you read this conversation.", ...(isAgent(app, who) && !name.includes("/") ? [say("What can you do?"), say("What did you do today?")] : []));
  return page(undefined, `This is the start of ${name}`, "Everybody in the channel reads what is\nwritten here. Name an agent and it answers.");
}

/** What a person asked and what follows it, apart, so what is asked next pushes it out. */
function sections(nodes) {
  const all = [];
  for (const node of nodes) {
    if (node.asked || !all.length) all.push([]);
    all.at(-1).push(node);
  }
  return all.map((inside) => col({ key: `exchange ${inside[0].key}`, wide: true }, inside));
}

/**
 * @param {any} app
 * @param {any[]} messages the ones to draw
 * @param {{ picked?: number, chosen?: string, size: number, far: boolean, top: number, edits: any, open: (key: string) => boolean, peek: (child: any) => any }} how the subchannel and the message that the arrows chose, how many are drawn, whether the end is far, where the screen begins, what createEdits() gives, whether a group of chats is open, and what createPeeks() gives
 */
export function threadTree(app, messages, { picked, chosen, size, far, top, edits, open, peek, busyWith }) {
  const work = app.work(app.state.channel);
  const items = withChats(threadOf(messages, Boolean(work)));
  const nodes = blocksOf(items.slice(-size), Boolean(work)).map(({ key, type, message, again, chats, at }) => {
    if (type === "day") return line(dayName(at), key);
    if (type === "cleared") return line("Agents start fresh from here", key);
    if (type === "reply") return col({ pt: 14, wide: true, key: "reply" }, block("reply now", false, undefined, faceNode("face now", work.bot, avatar(app, work.bot, 34)), faceNode("name now", work.bot, text(work.bot, { size: 15, line: 20.25, weight: 600 })), part("work")));
    const cards = chats && chatsNode(app, chats.map((one) => one.content.child), { key: `chats ${message.id}`, open: open(`chats ${message.id}`), picked: chats.find((one) => one.id === picked)?.content.child.id });
    return messageNode(app, message, again, { picked, chosen, edits, peek, chats: cards, top, busyWith });
  });
  const isEmpty = !app.loading(app.state.channel) && !messages.length && !work;
  const machines = quietOf(app).length > 0 && part("machines");
  return col({ grow: 1, basis: 0, wide: true }, col({ key: `thread ${app.state.channel}`, scroll: "end", grow: 1, basis: 0, wide: true, role: "main", scrolled: ["scrolled"], far, ...(items.length > size && { early: ["before"] }), rest: ["focus", "draft"], drop: ["attach"], label: "Messages" },
    col({ whole: true, wide: true, middle: true, end: !isEmpty, px: 20, pt: 24, pb: 12 },
      isEmpty ? [emptyNode(app), machines] : col({ maxw: WIDE, wide: true, together: true, key: "messages" },
        sections(nodes), machines))));
}
