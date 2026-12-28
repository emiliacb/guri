/**
 * Reads what an email says and writes the ones of guri. Anybody can send one, so nothing here takes longer than its size, and what is
 * too deep, too long or too much is left out. A raw email is a string with one character for each byte.
 */
const MAX_DEPTH = 8;
const MAX_PARTS = 100;
const MAX_HEADER = 65_536;
const MAX_ENCODED = 1_000_000; // of one text, before it is decoded
const MAX_TEXT = 100_000;
const MAX_IMAGES = 10;
const MAX_SUBJECT = 200;
const HIDDEN = ["head", "style", "script", "title"];
const BLOCKS = ["address", "blockquote", "br", "div", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "li", "p", "pre", "table", "tr"];
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** @typedef {{ text: string, plain: boolean, images: Buffer[], skipped: number }} Content "plain" if the text was not html, and in "skipped" how many attachments nobody read */

const bytes = (raw) => Buffer.from(raw, "latin1");

function toText(encoded, charset = "us-ascii") {
  if (!/^(us-)?ascii$/i.test(charset)) {
    try { return new TextDecoder(charset).decode(encoded); } catch {} // it does not exist
  }
  try { return new TextDecoder("utf-8", { fatal: true }).decode(encoded); } catch { return new TextDecoder("windows-1252").decode(encoded); }
}

const fromQuoted = (raw) => bytes(raw.replace(/=[ \t]*\r?\n/g, "").replace(/=([0-9a-f]{2})/gi, (_, code) => String.fromCharCode(parseInt(code, 16))));

// ─── The headers ─────────────────────────────────────────────────────────────────────────────────

/** @returns {{ headers: [string, string][], body: string }} the headers from top to bottom, with their names in lowercase and as they came. None if they are too long, because what is missing could change what they say */
export function split(raw) {
  const { index = raw.length, 0: gap = "" } = raw.match(/^\r?\n|\r?\n\r?\n/) ?? {};
  const lines = index >= MAX_HEADER ? [] : raw.slice(0, index).replace(/\r?\n(?=[ \t])/g, "").split(/\r?\n/);
  const headers = lines.map((line) => line.match(/^([!-9;-~]+)[ \t]*:(.*)$/)).filter(Boolean).map(([, name, value]) => /** @type {[string, string]} */ ([name.toLowerCase(), value.trim()]));
  return { headers, body: raw.slice(index + gap.length) };
}

export const headerOf = (headers, name) => headers.find(([other]) => other === name)?.[1];

/** A header as a person reads it, in one line. What it hides encoded cannot start another one. */
export function decodeHeader(value) {
  const words = toText(bytes(value)).replace(/(\?=)\s+(?==\?)/g, "$1");
  const text = words.replace(/=\?([^?\s*]{1,40})(?:\*[^?\s]{0,20})?\?([bq])\?([^?]*)\?=/gi, (_, charset, kind, word) => toText(/b/i.test(kind) ? Buffer.from(word, "base64") : fromQuoted(word.replaceAll("_", " ")), charset));
  return text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim();
}

function paramOf(value, name) {
  const [, quoted, word] = value.match(new RegExp(`;\\s*${name}=(?:"([^"]*)"|([^\\s;"]+))`, "i")) ?? [];
  return quoted ?? word;
}

// ─── The parts ───────────────────────────────────────────────────────────────────────────────────

/** @returns {Generator<[string, boolean]>} each part, and whether its end is there */
function* partsOf(body, boundary) {
  const mark = `--${boundary}`;
  let start;

  for (let at = body.indexOf(mark); at >= 0; at = body.indexOf(mark, at + mark.length)) {
    if (at && body[at - 1] !== "\n") continue;
    const end = body.indexOf("\n", at);
    const rest = body.slice(at + mark.length, end < 0 ? undefined : end).trim();
    if (rest && rest !== "--") continue; // of a longer boundary
    if (start !== undefined) yield [body.slice(start, Math.max(start, at - (body[at - 2] === "\r" ? 2 : 1))), true];
    if (rest || end < 0) return;
    start = end + 1;
  }
  if (start !== undefined) yield [body.slice(start), false];
}

/** Html as text, with a > before what it quotes. */
export function fromHtml(html) {
  let text = "";
  let quotes = 0;
  let at = 0;

  while (at < html.length) {
    const open = html.indexOf("<", at);
    text += html.slice(at, open < 0 ? undefined : open).replace(/\s+/g, " ");
    if (open < 0) break;
    const [, closes, tag = ""] = html.slice(open + 1, open + 20).match(/^(\/?)([a-z][a-z0-9]*)/i) ?? [];
    const name = tag.toLowerCase();
    const comment = html.startsWith("<!--", open);
    if (!name && !comment && html[open + 1] !== "!") {
      text += "<";
      at = open + 1;
      continue;
    }
    const end = html.indexOf(comment ? "-->" : ">", open);
    if (end < 0) break;
    at = end + (comment ? 3 : 1);
    if (!closes && HIDDEN.includes(name)) {
      const close = new RegExp(`</${name}`, "gi");
      close.lastIndex = at;
      at = close.exec(html)?.index ?? html.length;
    }
    if (name === "blockquote") quotes = Math.max(0, quotes + (closes ? -1 : 1));
    if (BLOCKS.includes(name)) text += quotes ? "\n> " : "\n";
  }
  return text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,4}));/gi, (whole, decimal, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = decimal ? Number(decimal) : parseInt(hex, 16);
    return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
  });
}

/** @returns {Content} */
function readPart(raw, whole, depth, left) {
  const empty = { text: "", plain: false, images: [], skipped: 0 };
  if (depth > MAX_DEPTH || left.parts-- <= 0) return { ...empty, skipped: 1 };

  const { headers, body } = split(raw);
  const kind = headerOf(headers, "content-type") ?? "text/plain";
  const type = kind.split(";")[0].trim().toLowerCase();

  if (type.startsWith("multipart/")) {
    const boundary = paramOf(kind, "boundary");
    if (!boundary) return empty;
    const parts = [];
    for (const [part, ended] of partsOf(body, boundary)) {
      parts.push(readPart(part, ended, depth + 1, left));
      if (left.parts <= 0) break;
    }
    const [same] = type === "multipart/alternative" ? [parts.find(({ text, plain }) => text && plain) ?? parts.findLast(({ text }) => text)] : [];
    return {
      text: same ? same.text : parts.map(({ text }) => text).filter(Boolean).join("\n\n").slice(0, MAX_TEXT),
      plain: parts.some(({ plain }) => plain),
      images: parts.flatMap(({ images }) => images),
      skipped: parts.reduce((sum, { skipped }) => sum + skipped, 0),
    };
  }

  const encoding = (headerOf(headers, "content-transfer-encoding") ?? "").toLowerCase();
  const decode = (encoded) => encoding === "base64" ? Buffer.from(encoded, "base64") : encoding === "quoted-printable" ? fromQuoted(encoded) : bytes(encoded);
  const attached = /^attachment/i.test(headerOf(headers, "content-disposition") ?? "");

  if (type.startsWith("image/") && whole && left.images-- > 0) return { ...empty, images: [decode(body)] };
  if (attached || !["text/plain", "text/html"].includes(type)) return { ...empty, skipped: 1 };
  const text = toText(decode(body.slice(0, MAX_ENCODED)), paramOf(kind, "charset"));
  return { ...empty, plain: type === "text/plain", text: (type === "text/html" ? fromHtml(text) : text).slice(0, MAX_TEXT) };
}

/**
 * @param {string} raw
 * @param {boolean} [whole] false if its end is missing
 * @returns {Content}
 */
export const readContent = (raw, whole = true) => readPart(raw, whole, 0, { parts: MAX_PARTS, images: MAX_IMAGES });

// ─── What the person wrote ───────────────────────────────────────────────────────────────────────

/** Like "From: ana", in any language. */
const isField = (line = "") => /^[\s*]*[^\s:>][^:]{0,24}:(?!\/\/)[\s*]*\S/.test(line);

/** Where the email of somebody else starts: a line that says so between dashes, the line of Outlook, or its headers written as text. */
function startsAnother(line, i, lines) {
  if (line.length < 200 && /^\s*-{4,}\s*[^-|\s].*-{4,}\s*$/.test(line)) return true;
  if (/^\s*_{20,}\s*$/.test(line)) return true;
  return [0, 1, 2].every((more) => isField(lines[i + more])) && /@|\b(19|20)\d\d\b/.test(lines.slice(i, i + 5).join(" ").slice(0, 2_000));
}

/**
 * Takes out what others wrote: the email that this one answers or forwards. It knows how the usual programs write it, and no more.
 * @returns {{ text: string, cut: boolean }}
 */
export function ownText(whole) {
  const lines = whole.replace(/\r\n?/g, "\n").split("\n");
  const signature = lines.findIndex((line) => line === "-- ");
  const own = signature < 0 ? lines : lines.slice(0, signature);
  const other = own.findIndex(startsAnother);
  const kept = [];
  let quoted = false;

  for (const line of other < 0 ? own : own.slice(0, other)) {
    const quote = line.startsWith(">");
    if (quote && !quoted) dropIntroduction(kept);
    if (!quote) kept.push(line.trimEnd());
    quoted = quote;
  }
  return { text: kept.join("\n").replace(/\n{3,}/g, "\n\n").trim(), cut: other >= 0 || own.some((line) => line.startsWith(">")) };
}

/** Takes out "On Thu, 24 Dec 2026, ana wrote:", which can have up to three lines, before what it quotes. */
function dropIntroduction(lines) {
  while (lines.length && !lines.at(-1)) lines.pop();
  const end = lines.length;
  let start = end;
  while (start && end - start < 3 && lines[start - 1]) start--;
  if (lines[end - 1]?.endsWith(":") && /\d/.test(lines.slice(start, end).join(" "))) lines.length = start;
  lines.push("");
}

// ─── Writing one ─────────────────────────────────────────────────────────────────────────────────

function encodeHeader(text) {
  if (/^[ -~]{0,60}$/.test(text) && !text.includes("=?")) return text;
  const words = [""];
  for (const letter of text) {
    if (Buffer.byteLength(words.at(-1) + letter) > 39) words.push("");
    words[words.length - 1] += letter;
  }
  return words.map((word) => `=?utf-8?B?${Buffer.from(word).toString("base64")}?=`).join("\r\n ");
}

/** The ids of the emails that a header names. */
export const idsOf = (value = "") => value.match(/<[!-;=?-~]{1,250}>/g) ?? [];

/**
 * @param {{ from: string, to: string, replyTo?: string, id: string, subject: string, references: string[], text: string }} email the references are the ids of the thread, and the last one is the one that it answers
 * @returns {string} ready to send, all in ASCII and in short lines that never start with a dot
 */
export function writeEmail({ from, to, replyTo, id, subject, references, text }) {
  const headers = {
    From: from,
    To: to,
    ...(replyTo && { "Reply-To": replyTo }),
    Subject: encodeHeader(decodeHeader(Buffer.from(subject).toString("latin1")).slice(0, MAX_SUBJECT)),
    Date: new Date().toUTCString().replace("GMT", "+0000"),
    "Message-ID": id,
    ...(references.length && { "In-Reply-To": references.at(-1), References: references.join("\r\n ") }),
    "Auto-Submitted": "auto-replied",
    "X-Auto-Response-Suppress": "All",
    "MIME-Version": "1.0",
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Transfer-Encoding": "base64",
  };
  for (const [name, value] of Object.entries(headers)) if (!/^[ -~]+(\r\n [ -~]+)*$/.test(value || " ")) throw new Error(`the header ${name} is not valid`);
  const body = Buffer.from(text.replace(/\r?\n/g, "\r\n")).toString("base64").replace(/.{76}/g, "$&\r\n");
  return `${Object.entries(headers).map(([name, value]) => `${name}: ${value}`).join("\r\n")}\r\n\r\n${body.trimEnd()}\r\n`;
}
