/** What a mail says, from how Gmail gives it, and one that is written for it: https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages */

const MAX_HTML = 1_000_000; // characters
const MAX_LINK = 200;
const HIDDEN = ["script", "style", "template", "title"];
const BLOCKS = ["address", "article", "blockquote", "br", "div", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "li", "p", "pre", "section", "table", "tr"];
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export const headerOf = ({ headers = [] }, name) => headers.find((one) => one.name.toLowerCase() === name)?.value;

/** Gmail also writes them in the few words that it shows of a mail. */
export const withoutEntities = (text) => text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,6}));/gi, (whole, decimal, hex, name) => {
  if (name) return ENTITIES[name.toLowerCase()] ?? whole;
  const code = decimal ? Number(decimal) : parseInt(hex, 16);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
});

const tidy = (text) => text.split("\n").map((line) => line.trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();

/** What somebody would read of a page, with where its links go. */
export function fromHtml(html) {
  let text = "";
  let hidden = 0;
  new HTMLRewriter().on("*", {
    element(node) {
      if (["td", "th"].includes(node.tagName)) text += " ";
      if (BLOCKS.includes(node.tagName)) text += "\n";
      if (!node.canHaveContent) return; // it has no end either, and to ask for it fails
      if (BLOCKS.includes(node.tagName)) node.onEndTag(() => { text += "\n"; });
      if (HIDDEN.includes(node.tagName)) {
        hidden++;
        node.onEndTag(() => { hidden--; });
      }
      const link = node.tagName === "a" && node.getAttribute("href");
      if (link && /^https?:/i.test(link) && link.length <= MAX_LINK) node.onEndTag(() => { text += ` <${link}>`; });
    },
  }).onDocument({ text(part) { if (!hidden) text += part.text.replace(/\s+/g, " "); } }).transform(html.slice(0, MAX_HTML));
  return tidy(withoutEntities(text));
}

/** Gmail can give a text in the letters that the mail says or already in UTF-8. */
function textOf(part) {
  const bytes = Buffer.from(part.body.data, "base64url");
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch {}
  const [, charset = "windows-1252"] = headerOf(part, "content-type")?.match(/charset="?([^\s";]+)/i) ?? [];
  try { return new TextDecoder(charset).decode(bytes); } catch { return new TextDecoder("windows-1252").decode(bytes); }
}

/** @returns {{ text: string, files: string[] }} the names of the files that it brings, which are not read */
export function readBody(payload) {
  const parts = [payload].flatMap(function all(part) { return [part, ...(part.parts ?? []).flatMap(all)]; });
  const isFile = ({ filename }) => Boolean(filename);
  const texts = (type) => parts.filter((part) => part.mimeType === type && !isFile(part) && part.body?.data).map(textOf);
  const plain = tidy(texts("text/plain").join("\n"));
  return { text: plain || texts("text/html").map(fromHtml).join("\n"), files: parts.filter(isFile).map(({ filename }) => filename) };
}

const WORD_CHARS = 11; // an encoded word can have 75 bytes: 12 around it, and 60 for 11 characters of 4
const LINE_CHARS = 76;
const oneLine = (text) => text.replace(/[\s\p{Cc}]+/gu, " ").trim(); // more lines would be more headers

/** A header can only have ASCII: https://www.rfc-editor.org/rfc/rfc2047 */
function encode(text) {
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  return (text.match(new RegExp(`.{1,${WORD_CHARS}}`, "gu")) ?? []).map((part) => `=?UTF-8?B?${Buffer.from(part).toString("base64")}?=`).join("\r\n ");
}

/** @param {Record<string, string | undefined>} headers @returns {string} the mail as Gmail wants it */
export function writeMime(headers, text) {
  const heads = Object.entries(headers).filter(([, value]) => value).map(([name, value]) => `${name}: ${encode(oneLine(value))}`);
  const body = Buffer.from(text.replace(/\r?\n/g, "\r\n")).toString("base64").match(new RegExp(`.{1,${LINE_CHARS}}`, "g")) ?? [];
  return Buffer.from([...heads, "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "", ...body].join("\r\n")).toString("base64url");
}
