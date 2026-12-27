/** What the addresses of a page and of a message show. The window never talks to the gateway, so what it asks for is answered here. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LINKS, PREVIEWS, addressIn, completeLink, createPreviews, wordsAsked } from "guri/ui";

const SIDE = 960; // pixels of one that was in SVG

/** The window draws no SVG. @returns {Promise<string>} in base64, as a PNG */
async function drawn(data) {
  const folder = mkdtempSync(join(tmpdir(), "guri-"));
  const [from, to] = ["picture.svg", "picture.png"].map((name) => join(folder, name));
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
        if (picture) window.send({ image: name, data: picture.type === "image/svg+xml" ? await drawn(picture.data) : picture.data });
      } catch {
        return card.isPicture ? null : card;
      }
      return { ...card, ...(picture && { picture: name, width: picture.width, height: picture.height }) };
    },
  });
  let completes = false;
  window.send({ plugin: PREVIEWS });

  return {
    /** What a field asks for. The number is a text, because it can be larger than the ones of JavaScript. */
    async answer({ number, path, draft }) {
      const words = wordsAsked(path);
      window.send({ answer: { number, draft, card: words === undefined ? await previews.ask(addressIn(path)) : await completeLink(app, words).catch(() => null) } });
    },
    /** The links are completed in both fields, from then on. */
    completeLinks() {
      if (completes) return;
      completes = true;
      for (const draft of [false, true]) window.send({ plugin: { ...LINKS, draft } });
    },
    /** Of a page that is read. Nothing until it is known, and null if there is none. */
    card(address) {
      previews.ask(address);
      return previews.known(address);
    },
    /** Of a message, which asks for it when it is near the screen. */
    inMessages: { card: previews.known },
    ask: previews.ask,
  };
}
