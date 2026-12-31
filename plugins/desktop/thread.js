/** The conversation: its messages, and what the agent that answers does now. */
import { answersOf, blocksOf, canEdit, canKeep, dayName, emptyText, isAgent, offerOf, previewOf, shownName, shownPlace, threadOf, workTexts, writtenBy, cutOf } from "guri/ui";
import { CORNER, around, avatar, button, col, dot, icon, iconButton, part, quietLink, quoteNode, row, text } from "./elements.js";
import { markdownNodes } from "./markdown.js";
import { openedNodes } from "./chats.js";

export const WIDE = 760;
export const WORDS = 46; // how far from the left line of the column its texts begin, as --words in the page

const clock = (at) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

const line = (words, key) => row({ key, wide: true, gap: 12, pt: 20 }, col({ grow: 1, h: 1, fill: "line" }), text(words, { size: 12, weight: 500, color: "quiet" }), col({ grow: 1, h: 1, fill: "line" }));

/** The picture or the name of who wrote, which opens their profile. */
const faceNode = (key, name, called, node) => row({ key, role: "button", label: `Profile of ${called}`, radius: CORNER.medium, shrink: true, do: ["center", "profile", name] }, node);
const nameNode = (called) => text(called, { size: 15, line: 20.25, weight: 600, cut: true, shrink: true });

/** The place of who writes, and what goes at its right. */
const block = (key, chosen, label, side, ...body) => row({ key, middle: false, gap: 12, wide: true, group: true, chosen, role: "article", label }, col({ w: 34 }, side), col({ grow: 1, basis: 0, shrink: true }, body));

/** The channels that somebody opened from here. What is in them is 8 px at the right of where it begins, so the hover goes around it. */
function openedNode(app, { message: { id, author, called, at }, again, line: opens, rows }, picked) {
  const key = `message ${id}`;
  const [when, day] = [clock(at), new Date(at).toLocaleString("en-GB")];
  return col({ key: `around ${key}`, wide: true, pt: again ? 4 : 14 },
    row({ key, wide: true, middle: false, gap: 4, group: true, role: "article" },
      col({ w: 34 }, again ? text(when, { size: 11, line: 32, tabular: true, color: "quiet", hovered: true, help: day }) : faceNode(`face ${id}`, author, called, avatar(app, author, 34))),
      col({ grow: 1, basis: 0, shrink: true },
        !again && row({ gap: 8, px: 8, baseline: true, middle: false }, faceNode(`name ${id}`, author, called, nameNode(called)), text(when, { size: 12, line: 16.2, tabular: true, color: "quiet", help: day })),
        openedNodes([opens, ...rows], picked))));
}

/** How one that stays looks when it is small: its name and the first line of what it says, as high as in the page, and where a click takes. */
function staying(app, { id, author, called, at, waiting, drawn: said, content: { images, sticker, quote } }, again, top) {
  const [first = images?.length ? "[image]" : sticker ? "[sticker]" : "", ...rest] = said.split("\n").filter((line) => !line.trimStart().startsWith("```")).map(previewOf).filter(Boolean);
  const pt = again ? 10 : 14, small = pt + 52.5; // its name, one line and 10 under it, as turns.js measures it
  const face = col({ wide: true, h: small, pt, fill: "back", sides: [0, 0, 1, 0], role: "button", label: `${called}: ${said}`, key: `small ${id}` },
    row({ wide: true, gap: 12, middle: false, ...(waiting && { opacity: 0.55 }) }, col({ w: 34 }, avatar(app, author, 34)), col({ grow: 1, basis: 0, shrink: true },
      row({ gap: 8, baseline: true, middle: false }, nameNode(called), text(clock(at), { size: 12, line: 16.2, tabular: true, color: "quiet" })),
      row({ gap: 2, middle: false }, text(first, { size: 15, line: 22.5, color: "read", cut: true, shrink: true }), rest.length > 0 && text("…", { size: 15, line: 22.5, color: "quiet" })))));
  // What has something before its first line cannot hold where it is and end as the small one.
  return { small, top, face, do: ["center message", id], swaps: Boolean(again || quote || images?.length || sticker || /^\s*(```|\||#|>|[-*] |\d+\. )/.test(said)) };
}

/** The task that a message offers, and the way to its chat once somebody added it. */
function offerNode(message) {
  const offer = offerOf(message);
  if (!offer) return undefined;
  const act = (label, key) => quietLink(label, ["center", "follow", `message ${message.id}`, key], 13, { key: `${label} ${message.id}` });
  if (offer.settings) return row({ pt: 3 }, act(offer.text, "o"));
  if (offer.channel) return row({ pt: 3, gap: 5, maxw: 600 }, icon("arrow-right", { size: 13, color: "quiet" }), quietLink(offer.text, ["center", "follow", `message ${message.id}`, "o"], 13, { key: `task ${message.id}`, shrink: true }));
  return row({ pt: 3, gap: 12, maxw: 600, flow: true }, text(offer.text, { size: 13, color: "quiet", wrap: true, shrink: true }), offer.acts && row({ gap: 12 }, act(offer.acts[0], "a"), act(offer.acts[1], "d")), offer.file && act(offer.file, "o"));
}

function messageNode(app, message, again, { asked, chosen, edits, top, busyWith }) {
  const { id, person, author, called, at, thread, drawn: said, content: { system, images, sticker, quote } } = message;
  const key = `message ${id}`;
  const alone = system && !person; // a notice, which has no name and no face
  const ring = key === chosen && !edits.isOn(message) && around(7, CORNER.medium);
  const quoted = quote && row({ maxw: 600, pt: 2, pb: 3 }, quoteNode(quote, quote.channel ? { key: `quoted ${id}`, role: "button", label: `Go to what ${called} quotes`, do: ["find", quote.id, quote.channel] } : {}));
  const change = canEdit(message) && iconButton("edit", `Change what ${author === app.state.person ? "you" : called} wrote`, ["edit", "start", id], { size: 14, w: 26, h: 26, fill: "back", key: `change ${id}` });
  const keeps = canKeep(app, message) && iconButton("plus", "Save this sticker", ["center", "follow", key, "s"], { size: 16, w: 26, h: 26, fill: "back", key: `keep ${id}`, help: "Save sticker" });
  const more = iconButton("more", "What to do with it", ["center", "more", key], { size: 14, w: 26, h: 26, fill: "back", key: `more ${key}` });
  const startsWithCode = again && said?.trimStart().startsWith("```"); // its button to copy would be below these
  const acts = row({ pin: [startsWithCode ? -22 : -4, 0, null, null], hovered: true }, iconButton("reply", "Quote", ["answer", id, "q"], { size: 14, w: 26, h: 26, fill: "back", key: `quote ${id}`, help: "Quote" }), (message.thread || app.can("member")) && iconButton("message", "Thread", ["answer", id, "t"], { size: 14, w: 26, h: 26, fill: "back", key: `thread ${id}`, help: "Thread" }), more, change, keeps);
  // Gray until it is read.
  const faded = (node) => message.waiting && node ? { ...node, opacity: 0.55 } : node;
  const act = (image, label, edited) => iconButton(image, label, ["take", id, edited], { size: 14, w: 26, h: 26, fill: "back", key: `${label} ${id}`, help: label });
  const taking = message.waiting && row({ pin: [startsWithCode ? -22 : -4, 0, null, null], hovered: true }, author === app.state.person ? [act("edit", "Edit", true), act("x", "Remove", false)] : change);
  const waits = message.waiting && `Waits, ${called}: ${said}`; // the gray says it only to who sees
  const where = message.waiting && !app.work(app.state.channel) && busyWith(message);
  const words = edits.formOf(message) ?? [
    quoted, col({ wide: true, gap: 8 }, markdownNodes(app, { text: said?.trim() ? said : "(no reply)", images, sticker }, key).map((node) => alone && node.t === "text" ? { ...node, size: 14, line: 21, color: "quiet" } : node)), message.edited && row({ pt: 3.5, pb: 1 }, edits.linkOf(message)), offerNode(message), thread && row({ pt: 3, gap: 5 }, icon("message", { size: 13, color: "quiet" }), quietLink(answersOf(thread), ["answer", id, "t"], 13, { key: `answers ${id}` })), where && text(where, { size: 12, color: "quiet" }),
  ].map(faded).concat(taking || acts);
  // `asked` puts it apart from what is before, edited or not: else it is mounted again
  const passes = { asked, ...(asked && !edits.isOn(message) && { stays: staying(app, message, again, top) }) };
  if (again || alone) return col({ pt: 10, wide: true, key: `around ${key}`, ...passes }, block(key, key === chosen, waits, faded(text(clock(at), { size: 11, line: 23, tabular: true, color: "quiet", hovered: true, help: new Date(at).toLocaleString("en-GB") })), ring, words));
  return col({ pt: 14, wide: true, key: `around ${key}`, ...passes }, block(key, key === chosen, waits, faded(faceNode(`face ${id}`, author, called, avatar(app, author, 34))), ring,
    faded(row({ gap: 8, baseline: true, middle: false }, faceNode(`name ${id}`, author, called, nameNode(called)), text(clock(at), { size: 12, line: 16.2, tabular: true, color: "quiet", help: new Date(at).toLocaleString("en-GB") }), writtenBy(message) && text(writtenBy(message), { size: 12, line: 16.2, color: "quiet" }))), words));
}

/** What is left of a message that cannot be drawn: who wrote it, and its text as it was written. */
const plainNode = ({ id, called, content }, asked) => col({ pt: 14, wide: true, key: `around message ${id}`, asked }, block(`message ${id}`, false, undefined, undefined, nameNode(called), text(content.text, { wrap: true })));

/** What the agent does now, which changes each second, apart from the conversation. */
export function workTree(work, now) {
  if (!work) return undefined;
  const [doing, long] = workTexts(work, now);
  return row({ gap: 8, h: 28, role: "status" }, dot("good", { pulse: true, w: 8, h: 8 }), text(doing), long && text(long, { tabular: true, color: "quiet" }),
    button("Stop", ["stop"], "", { small: true, ink: "quiet", icon: "stop", key: "stop the work" }));
}

/** What to do where there is nothing to read. */
function emptyNode(app) {
  const { state } = app;
  const name = app.placeName(state.channel);
  const who = name.startsWith("@") && name.slice(1).split("/")[0];
  const { progress } = app.places().find(({ id }) => id === state.channel) ?? {};
  const page = (lead, title, about, ...choices) => col({ grow: 1, wide: true, middle: true, center: true, gap: 6, py: 20 }, lead, text(title, { size: 17, weight: 600, track: -0.01 }), about && text(about, { color: "quiet", wrap: true, mid: true, maxw: 370 }), choices.length > 0 && row({ gap: 8, pt: 14, flow: true, center: true }, choices));
  const say = (words) => button(words, ["say", words]);
  if (app.isOpenRow) return page(undefined, "Nothing was written yet", "");
  if (progress) return page(avatar(app, progress.agent, 34), name.split("/").at(-1), emptyText(app, progress));
  if (who) return page(avatar(app, who, 34), shownPlace(app, name), "", ...(isAgent(app, who) && !name.includes("/") ? [say("What can you do?"), say("What did you do today?")] : []));
  return page(undefined, `This is the start of ${name}`, "Everybody in the channel reads what is\nwritten here. Name an agent and it answers.");
}

/** What a person asked and what follows it, apart, so what is asked next pushes it out. */
function sections(nodes) {
  const all = [];
  for (const node of nodes) {
    if (node.asked || !all.length) all.push([]);
    all.at(-1).push(node);
  }
  // The first one has no question over it while older ones can still come, and keeps its key then, or what is read would not be held.
  return all.map((inside) => col({ key: `exchange ${inside[0].asked ? inside[0].key : "first"}`, wide: true }, inside));
}

/**
 * @param {any} app
 * @param {any[]} messages the ones of the conversation that are here
 * @param {{ wide: number, picked?: number, chosen?: string, size: number, far: boolean, top: number, edits: any, opened: (items: any[]) => any[] }} how `wide` it can be, the line of the channels that were opened and the message that the arrows chose, how many are drawn and up to which message, whether more can be asked for above and below, whether the end is far, where the screen begins, what createEdits() gives, and withOpened() of the items
 */
export function threadTree(app, messages, { wide, picked, chosen, size, until, keeps, above, below, far, top, edits, opened, busyWith }) {
  const work = app.work(app.state.channel);
  const items = opened(threadOf(messages, Boolean(work))).filter(({ type }) => type !== "reply" || work); // one that is not drawn takes no place
  const { items: drawn, above: isMore, isCut } = cutOf(items, { size, until, above, below });
  const called = work && shownName(app, work.bot);
  const nodes = blocksOf(drawn, Boolean(work) && !isCut).map((one) => {
    const { key, type, message, again, asks, at } = one;
    if (type === "day") return line(dayName(at), key);
    if (type === "cleared") return line("Agents start fresh from here", key);
    if (type === "reply") return col({ pt: 14, wide: true, key: "reply" }, block("reply now", false, undefined, faceNode("face now", work.bot, called, avatar(app, work.bot, 34)), faceNode("name now", work.bot, called, nameNode(called)), part("work")));
    if (type === "opened") return openedNode(app, one, picked);
    return app.part("a message", () => messageNode(app, message, again, { asked: asks, chosen, edits, top, busyWith }), () => plainNode(message, asks));
  });
  const isEmpty = !app.loading(app.state.channel) && !messages.length && !work;
  return col({ grow: 1, basis: 0, wide: true }, col({ key: `thread ${app.state.channel}`, scroll: isCut ? "y" : "end", sharp: true, grow: 1, basis: 0, wide: true, role: "main", scrolled: ["scrolled"], keeps, far: far || isCut, ...(isMore && { early: ["before"] }), ...(isCut && { late: ["after"] }), rest: ["focus", "draft"], drop: ["attach"], label: "Messages" },
    col({ whole: true, wide: true, middle: true, end: !isEmpty, px: 20, pt: 24, pb: 18 },
      isEmpty ? emptyNode(app) : col({ maxw: wide, wide: true, together: true, key: "messages" },
        sections(nodes)))));
}
