/** How a message is drawn, with the prompt that the person has in their shell. */
import { execFile } from "node:child_process";
import { NOWHERE, answeredIn, answersOf, arrowOf, editedBy, loadingText, offerOf, quotedText, writtenBy } from "guri/ui";
import { lineRow } from "./line.js";
import { rowOf, under } from "./hits.js";
import { HANG, SOFT, codeRows, markdownRows, paint, wrap } from "./markdown.js";
import { clean, short, tint } from "./text.js";

const PINNED_ROWS = 3; // of the message that stays at the top
/** What answers an offer, at the end of its line. */
export const actsText = (acts) => acts.join("  ");
const PLACE = "TEXT"; // where the text goes in a prompt

const fill = (style, text, plain) => style.includes(PLACE) ? style.replace(PLACE, () => text) : plain;

/** Draws a prompt with the functions in ~/.zshrc. Detached, so zsh cannot take over the terminal. */
const zsh = (segments) => new Promise((done) => {
  const script = `print -rn -- @@; print -rnP -- "$(${segments} && prompt_end)"`;
  const child = execFile("zsh", ["-ic", script], { detached: true, timeout: 3_000 }, (_error, out) => done(out?.split("@@").pop() ?? ""));
  child.stdin?.end();
});

const [segment, idle, nowhere] = await Promise.all(["prompt_segment black default TEXT", "prompt_segment blue black TEXT", "prompt_segment black 244 TEXT"].map(zsh));
const margin = " ".repeat(Math.max(0, Bun.stripANSI(segment).indexOf("TEXT"))); // what the prompt leaves before a name, so bots start there too

/** The name of who wrote, as much of it as fits in a row. */
export const nameIn = (called, width) => short(called, width - 8);

export const loading = (work, now) => paint(33, loadingText(work, now));

/** What a message quotes, in one row. */
export const quoteRow = (quote, width) => paint(90, short(`▏ ${quote.author ? `${clean(answeredIn(quote))} ` : ""}${clean(quotedText(quote))}`, width));

function openAddress(address) {
  if (!process.env.SSH_CONNECTION) execFile(process.platform === "darwin" ? "open" : "xdg-open", [address], () => {});
}

/** The rows of a message, where a click on the name of a GIF or a video opens it. */
export function opening(rows, addresses, titleOf) {
  const media = [...addresses].map((address) => [titleOf(address), address]).filter(([title]) => /^(GIF|Video): /.test(title ?? ""));
  return rows.map((row) => {
    const [name, address] = (typeof row === "string" && media.find(([title]) => row.includes(title))) || [];
    if (!name) return row;
    const [before, ...after] = row.split(name);
    return rowOf(before, { text: name, run: () => openAddress(address) }, after.join(name));
  });
}

/** What is offered, whole, because a person accepts what they read. What answers it is always in the last row. */
function offerRows({ text, acts }, room) {
  const [rows, answers] = [wrap(clean(text), room), actsText(acts)];
  const isBeside = Bun.stringWidth(rows.at(-1)) + 2 + answers.length <= room;
  return [...rows.slice(0, isBeside ? -1 : undefined).map((row) => paint(90, row)), `${isBeside ? `${paint(90, rows.at(-1))}  ` : ""}${paint(1, answers)}`];
}

/** The rows of a message, after the one that it quotes, with one more if nobody wrote it at that moment, one if it was edited, one if it has a thread, and the last ones if it offers a task. The text hangs to the right of the name, and a reply on its way has `loading` instead. Gray until a bot reads it. With `again` the name is left out, `titleOf` says what the address of a preview is called, and `code` is which of its codes is chosen. With codes, `codes` of what it gives has the rows of each one. */
export function messageRows({ person, author, called: whole, drawn: said, content, waiting, color, edited, thread }, width, again = false, picked = false, titleOf, code) {
  const name = nameIn(whole, width);
  const called = picked ? paint(7, name) : color ? tint(color, name) : name;
  const notice = content.system && !person; // no name, only what happened
  const who = person ? fill(segment, called, color ? `${called} ` : paint(36, `${called} `)) : notice ? `${margin}${picked ? `${paint(7, "·")} ` : ""}` : `${margin}${paint(color ? 1 : "1;32", called)} `;
  const text = clean(content.sticker ? `[sticker ${content.text}]` : said ?? "");
  const drawn = content.loading;
  const indent = Bun.stringWidth(who);
  const above = indent > width / 2; // too narrow to indent
  const room = above ? width : width - indent;
  const rows = drawn ? drawn.split("\n").flatMap((line) => wrap(line, room).map((row, i) => (i ? SOFT : HANG) + row)) : markdownRows(text.trim() ? text : "(no reply)", room, waiting || notice, titleOf, true, code);
  const codes = drawn ? [] : codeRows(text, room, titleOf, true);
  const says = writtenBy({ person, content });
  if (content.quote) rows.unshift(quoteRow(content.quote, room));
  if (says) rows.push(paint(90, clean(says)));
  if (edited) rows.push(paint(90, clean(editedBy(edited))));
  if (thread) rows.push(paint(90, `↳ ${answersOf(thread)}`));
  const offer = !drawn && offerOf({ author, content });
  if (offer?.acts) rows.push(...offerRows(offer, room));
  else if (offer?.file) rows.push(`${paint(90, clean(offer.text))}  ${paint(1, offer.file)}`);
  else if (offer?.settings) rows.push(paint(1, short(offer.text, room)));
  else if (offer) rows.push(paint(90, short(`${offer.channel ? "→ " : ""}${clean(offer.text)}`, room)));

  const out = above ? ["", ...(again ? [] : [who]), ...rows] : ["", ...rows.map((row, i) => (i || again ? " ".repeat(indent) : who) + row)];
  const before = 1 + (content.quote ? 1 : 0) + (above && !again ? 1 : 0);
  return Object.assign(out, codes.length && { codes: codes.map(({ start, end }) => ({ start: start + before, end: end + before })) }, offer && { offered: offer.acts ? offerRows(offer, room).length : 1 });
}

/**
 * The line of the channels that a message opened, and the ones below it while it is open. A click presses one, and one on its last mark `turns` what it opened.
 * @param {any} item one of the type "opened" of withOpened()
 * @returns {{ rows: import("./hits.js").Row[], stops: any[] }} `stops` is each one with the rows where it is
 */
export function openedRows({ message, under: isUnder, line, rows }, width, { picked, press, turns }) {
  const head = messageRows({ ...message, content: { loading: PLACE } }, width, isUnder).slice(isUnder ? 1 : 0);
  const [lead] = head.pop().split(PLACE);
  const stops = [];
  for (const one of [line, ...rows]) {
    const { id, channel, title, rest, text = "", asks, waits, open, depth } = one;
    const before = depth === undefined ? lead : " ".repeat(Bun.stringWidth(lead) + 2 * (depth + 1));
    const mark = open === undefined ? "" : arrowOf(open);
    const marks = `${rest ? ` ${rest}` : ""}${waits ? " ●" : ""}${channel === undefined ? "" : " ›"}${mark && ` ${mark}`}`;
    const room = Math.max(1, width - Bun.stringWidth(before + marks) - 2);
    const name = short(clean(title), room);
    const start = head.length;
    const does = { run: () => press(one) };
    const says = clean(text).replace(/\n/g, " ");
    head.push(under(rowOf(before, id === picked ? paint(7, ` ${name} `) : name, rest ? paint(90, ` ${rest}`) : "", waits ? paint(35, " ●") : "", channel === undefined ? "" : paint(90, " ›"),
      mark && { text: paint(90, ` ${mark}`), run: () => channel === undefined ? press(one) : turns(id) }, says && !asks ? paint(90, short(`  ${says}`, Math.max(0, room - Bun.stringWidth(name)))) : ""), width, does));
    if (asks) head.push(under(paint(35, short(`${before}  ${says}`, width)), width, does));
    stops.push({ ...one, start, end: head.length });
  }
  return { rows: head, stops };
}

/**
 * What covers the top of the conversation: the last message of a person that starts above `first`, cut if it is long.
 * The next one pushes it out.
 */
export function pinnedRows(asked, first, room, width) {
  const last = asked.findLast(({ start }) => start < first);
  if (!last || room < 4 * PINNED_ROWS) return [];

  const next = asked.find(({ start }) => start >= first);
  const more = last.rows.length - PINNED_ROWS;
  const label = more > 0 ? `… +${more} ` : "";
  const rows = [...last.rows.slice(0, PINNED_ROWS), paint(90, label + "─".repeat(Math.max(0, width - label.length)))];
  return rows.slice(0, next ? next.start - first : rows.length);
}

export const tokenLabel = () => fill(idle, "token", paint(36, "token> "));

/** One of what is chosen before the input. Each one says what it has now, or `none` in gray while it has nothing, or has the field of its name. */
const chooser = (value, style, run, none, field, opens = true) => {
  if (field) return { text: fill(idle, `${field}${arrowOf(true)}`, `${field}${paint(36, arrowOf(true))} `), keeps: true, run() {} };
  const text = `${value || none}${opens ? ` ${arrowOf(false)}` : ""}`;
  return { text: value ? fill(idle, style ? paint(style, text) : text, paint(style || 36, `${text} `)) : fill(nowhere, text, paint(90, `${text} `)), run };
};

/** The small field in the place of a name, if it is over that one. */
export const fieldOver = (small, line) => (over, most, sign = "") => {
  if (small?.over !== over) return undefined;
  const before = /^([@#]|$)/.test(line.text) ? "" : sign; // one that is written takes its place
  const columns = Math.min(most - before.length, Bun.stringWidth(line.text || small.hint)) + 1; // the last one is of the cursor, where the space before the arrow is
  return paint(36, before) + paint(small.missing ? "4;31" : 39, lineRow(line, columns, small.hint));
};

/**
 * The place and the computer of the next message, one beside the other.
 * @param {(over: "place" | "host", most: number, sign?: string) => string | undefined} fieldOf what is drawn while the name of one is written, in so many columns at most with the # or @ that goes before it
 */
export const choosersOf = (place, computer, width, { seek, chooseHost }, fieldOf) => {
  const third = Math.floor(width / 3);
  return [
    chooser(short(clean(place ?? ""), third), "", () => seek(), NOWHERE.length > width / 3 ? "Place" : NOWHERE, fieldOf("place", third, /^[@#]/.exec(place)?.[0])),
    ...(computer ? [chooser(short(clean(computer.value), computer.settings ? Math.floor(width / 2) : third), computer.host.missing && 31, chooseHost, "", fieldOf("host", third), !computer.settings)] : []),
  ];
};

/** The screen where no conversation is open: a title, whose place is of the `tall` screen, so it does not move when something opens over the input. */
export const startRows = (greeting, width, height, tall) => Array.from({ length: height }, (_, i) => i === Math.min(Math.floor(tall / 3), height - 1) ? `${" ".repeat(Math.max(0, Math.floor((width - Bun.stringWidth(greeting)) / 2)))}${paint(1, short(greeting, width))}` : "");
