/** What a page says of itself in its head, for others to show it. Only texts and addresses come out of here. */

/** The letters that HTML writes with a name or a number. */
const lettersOf = (text) => text.replace(/&(?:#\d+|#x[\da-f]+|\w+);/gi, (one) => Bun.markdown.html(one).replace(/^<p>|<\/p>\s*$/g, "").replace(/&(amp|lt|gt|quot);/g, (_, name) => ({ amp: "&", lt: "<", gt: ">", quot: '"' })[name]));
const LONGEST = 2_000; // letters of a title or of a text
const clean = (text) => lettersOf((text ?? "").slice(0, LONGEST)).replace(/[\s\p{Cc}]+/gu, " ").trim() || undefined;

function decode(type, body) {
  const [, said] = type.match(/charset=["']?([\w-]+)/i) ?? body.subarray(0, 1024).toString("latin1").match(/<meta[^>]+charset=["']?([\w-]+)/i) ?? [];
  try { return new TextDecoder(said ?? "utf-8").decode(body); } catch { return new TextDecoder().decode(body); }
}

/** @param {{ address: string, type: string, body: Buffer }} page @returns {{ title?: string, text?: string, image?: string, isVideo: boolean }} */
export function saidBy({ address, type, body }) {
  const tags = {};
  let title = "";
  let titles = 0;
  new HTMLRewriter()
    .on("meta", { element(meta) {
      const name = (meta.getAttribute("property") ?? meta.getAttribute("name") ?? "").toLowerCase();
      const content = clean(meta.getAttribute("content"));
      if (content) tags[name] ??= content;
    } })
    .on("title", { element() { titles++; }, text({ text }) { if (titles === 1 && title.length < LONGEST) title += text; } })
    .transform(decode(type, body));
  const image = tags["og:image:secure_url"] && !tags["og:image"]?.startsWith("https:") ? tags["og:image:secure_url"] : tags["og:image"] ?? tags["og:image:url"] ?? tags["twitter:image"] ?? tags["twitter:image:src"];
  return {
    title: tags["og:title"] ?? tags["twitter:title"] ?? clean(title), text: tags["og:description"] ?? tags["twitter:description"] ?? tags.description,
    image: image && URL.parse(image, address)?.href, isVideo: Boolean(tags["og:video"] ?? tags["og:video:url"] ?? tags["og:video:secure_url"]),
  };
}
