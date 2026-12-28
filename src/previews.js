/** What the addresses of the pages show, as every screen has it: ![words](address) is a preview. The browser loads this file too. */

const PATH = "/previews/card?of=";
/** The plugin of Rubric that asks for them. What it asks for never leaves the screen, which gives it what `ask` has. */
export const PREVIEWS = { name: "previews", address: "/previews", card: [{ starts: "![", route: "GET /card?of=" }] };
export const previewPath = (address) => PATH + encodeURIComponent(address);
export const addressIn = (path) => decodeURIComponent(path.slice(PATH.length));

/** The largest picture of an address in a message, and the space that one has before it arrives. */
export const PICTURE = { width: 420, height: 236 };
/** Whether an address looks like one of a picture, to keep its space before anything is asked. */
export const leadsToPicture = (address) => /\.(?:png|jpe?g|gif|webp|avif|svg)(?:[?#]|$)/i.test(address);

const isHttp = (address) => /^https?:\/\//i.test(address);

/**
 * With `isPicture` the address leads to a picture, and otherwise the picture is of its card. With `plays` it leads to a video.
 * A picture that moves has one of its pictures in `still`, for who asked for less motion and where it cannot move.
 * @typedef {{ title: string, text?: string, picture?: { type: string, data: string, still?: string, width?: number, height?: number }, isPicture?: boolean, isVideo?: boolean, plays?: boolean }} Card
 */

/**
 * @param {any} app
 * @param {{ prepare?: (address: string, card: Card) => any, onChange?: () => void }} [on] `prepare` makes of a card what the screen needs, at once or later
 */
export function createPreviews(app, { prepare = (_, card) => card, onChange = () => {} } = {}) {
  const known = new Map(); // by address: its card, null if it has none, or undefined until it is known
  const asked = new Map();

  async function load(address) {
    let card = null;
    try {
      const found = isHttp(address) ? (await app.call("GET /preview", { of: address })).card : null;
      if (found && !(found.isPicture && !found.picture)) card = await prepare(address, found);
    } catch {} // it is a link
    known.set(address, card);
    onChange();
    return card;
  }

  return {
    /** Asks for one, once. @returns {Promise<any>} its card, or null */
    ask(address) {
      if (!asked.has(address)) asked.set(address, load(address));
      return asked.get(address);
    },
    known: (address) => known.get(address),
    /** The next time it is asked for again. */
    forget(address) { for (const one of [known, asked]) one.delete(address); },
  };
}

/** The spans of a text by what they are: the ones of each preview together, and the others as they come. One that has not to be seen is as the others. */
export function partsOf(spans, isSeen = () => true) {
  const parts = [];
  for (const span of spans) {
    const last = parts.at(-1);
    const isPreview = span.preview && isSeen(span.href);
    if (isPreview && last?.address === span.href) last.spans.push(span);
    else if (isPreview) parts.push({ address: span.href, spans: [span] });
    else if (last && !last.address) last.spans.push(span);
    else parts.push({ spans: [span] });
  }
  return parts;
}
