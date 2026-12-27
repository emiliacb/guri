/** What an address shows: its picture, or the card with what its page says of itself. */
import { lookup } from "node:dns/promises";
import { isHttp, openWith } from "./open.js";
import { pictureOf } from "./picture.js";
import { saidBy } from "./tags.js";

const TIME = 4_500; // the screens wait for 5 seconds
const PAGE = 512 * 1024;
const PICTURE = 10 * 1024 * 1024;
const LARGEST = { photo: 1280, card: 480 }; // pixels, of the longest side
const FRESH = 60 * 60_000;
const AGAIN = 60_000; // before one that did not answer is asked again
const MOST = 100; // that are kept
const MOST_BYTES = 64 * 1024 * 1024; // of their pictures, which can be GIFs

/** @param {{ find: (name: string) => Promise<{ address: string, family: number }[]>, isPublic?: (address: string) => boolean }} network */
export function createReader(network) {
  const open = openWith(network);
  const known = new Map(); // by address: when it ends, and what it shows or a promise of it

  async function picture(address, largest, signal) {
    try {
      const { type, body } = await open(address, { accept: "image/*", limit: PICTURE, signal });
      return await pictureOf(type, body, largest);
    } catch { return undefined; }
  }

  async function show(address) {
    const signal = AbortSignal.timeout(TIME);
    const page = await open(address, { accept: "text/html,image/*;q=0.9,*/*;q=0.5", limit: PICTURE, cut: { type: /html/, at: PAGE }, wants: /html|^image\//, signal });
    if (page.type.startsWith("image/")) return { title: address, picture: await pictureOf(page.type, page.body, LARGEST.photo, true), isPicture: true };
    if (page.type.startsWith("video/")) return { title: address, isVideo: true, plays: true };
    if (!page.type.includes("html")) return { title: address, isVideo: false };
    const { title = address, text, image, isVideo } = saidBy(page);
    return { title, text, picture: image && isHttp(image) ? await picture(image, LARGEST.card, signal) : undefined, isVideo };
  }

  /** Drops the oldest ones while there are too many, or they are too heavy. */
  function trim() {
    let size = [...known.values()].reduce((all, one) => all + (one.size ?? 0), 0);
    while (known.size > MOST || size > MOST_BYTES) {
      const [address, one] = known.entries().next().value;
      known.delete(address);
      size -= one.size ?? 0;
    }
  }

  return async (address) => {
    const has = known.get(address);
    if (has && has.until > Date.now()) return has.card;
    const one = { until: Infinity, card: show(address).then((card) => {
      one.until = Date.now() + FRESH;
      one.size = (card.picture?.data.length ?? 0) + (card.picture?.still?.length ?? 0);
      trim();
      return card;
    }, () => { one.until = Date.now() + AGAIN; return null; }) };
    known.delete(address);
    known.set(address, one);
    trim();
    return one.card;
  };
}

const reader = createReader({ find: (name) => lookup(name, { all: true }) });

/** @returns {Promise<{ card: import("guri/ui").Card | null }>} nothing if it does not answer */
export const read = async ({ of }) => ({ card: await reader(String(of)) });
