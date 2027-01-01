/** What the addresses of a page and of a message show. The window never talks to the gateway, so what it asks for is answered here. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EMBEDS, LINKS, PREVIEWS, addressIn, completeLink, createPreviews, embedAsked, embedsOf, markChosen, pagesOf, wordsAsked } from "guri/ui";
import { col } from "./elements.js";
import { markdownNodes } from "./markdown.js";

const SIDE = 960; // pixels of one that it makes

/** The window draws no SVG and no AVIF. @returns {Promise<string>} in base64, as a PNG */
async function drawn({ type, data }) {
  const folder = mkdtempSync(join(tmpdir(), "guri-"));
  const [from, to] = [type === "image/avif" ? "picture.avif" : "picture.svg", "picture.png"].map((name) => join(folder, name));
  try {
    writeFileSync(from, Buffer.from(data, "base64"));
    await Bun.$`sips -s format png -Z ${SIDE} ${from} --out ${to}`.quiet();
    return readFileSync(to).toString("base64");
  } finally { rmSync(folder, { recursive: true }); }
}

/** @param {{ app: any, window: any, redraw: () => void }} options */
export function createWindowPreviews({ app, window, redraw }) {
  const previews = createPreviews(app, {
    onChange: redraw,
    async prepare(address, { picture, ...card }) {
      const name = `preview ${address}`; // ui.rs gives these to the field
      try {
        if (picture) window.send({ image: name, data: ["image/svg+xml", "image/avif"].includes(picture.type) ? await drawn(picture) : picture.data, ...(picture.still && { still: picture.still }) });
      } catch {
        return card.isPicture ? null : card;
      }
      return { ...card, ...(picture && { picture: name, width: picture.width, height: picture.height }) };
    },
  });
  let completes = false;
  const embeds = new Map(); // what the fields show of other pages: the path of each one, whether it is in the draft, and the tree that was sent
  for (const plugin of [EMBEDS, PREVIEWS]) window.send({ plugin });

  function sendEmbed(one) {
    const { path, draft } = one;
    const context = { ...app, isPage: !draft, pages: () => pagesOf(app), previews: all, embeds: embedsOf(app, { inPage: !draft }) };
    const text = JSON.stringify(col({ wide: true }, markdownNodes(context, { text: `![[${embedAsked(path)}]]` }, `${draft ? "draft" : "note"} ${path}`)));
    if (one.sent === text) return;
    one.sent = text;
    window.send({ embed: { path, draft, tree: JSON.parse(text) } });
  }

  const all = {
    /** What a field asks for. The number is a text, because it can be larger than the ones of JavaScript. */
    async answer({ number, path, draft }) {
      const marked = await markChosen(app, path);
      if (marked) return window.send({ answer: { number, draft, card: marked } });
      const words = wordsAsked(path);
      const embed = embedAsked(path);
      if (embed !== undefined) {
        const one = { path, draft };
        embeds.set(`${draft} ${path}`, one);
        sendEmbed(one);
        return window.send({ answer: { number, draft, card: { title: embed, isDrawn: true } } });
      }
      window.send({ answer: { number, draft, card: words === undefined ? await previews.ask(addressIn(path)) : await completeLink(app, words).catch(() => null) } });
    },
    /** The links are completed in both fields, from then on. */
    completeLinks() {
      if (completes) return;
      completes = true;
      window.send({ plugin: { ...EMBEDS, draft: true } });
      for (const draft of [false, true]) window.send({ plugin: { ...LINKS, draft } });
    },
    /** What the fields show of other pages, as it is now. */
    update: () => embeds.forEach(sendEmbed),
    /** Of a page that is read. Nothing until it is known, and null if there is none. */
    card(address) {
      previews.ask(address);
      return previews.known(address);
    },
    /** Of a message, which asks for it when it is near the screen. */
    inMessages: { card: previews.known },
    ask: previews.ask,
  };
  return all;
}
