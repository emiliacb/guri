/** What the addresses of a page show, drawn by Rubric where the page is written and where it is read. */
import { addressIn, createPreviews, previewPath } from "/ui.js";
import { element } from "./element.js";

let rubric; // what draws them

export function createPagePreviews(app) {
  const pictures = new Set(); // the addresses of what arrived, and the only ones that are loaded
  const previews = createPreviews(app, {
    prepare(_, { picture, ...card }) {
      if (!picture) return card;
      const { type, data, width, height } = picture;
      const address = URL.createObjectURL(new Blob([Uint8Array.fromBase64(data)], { type }));
      pictures.add(address);
      return { ...card, picture: address, width, height };
    },
  });
  /** What createEditor() needs to show them. */
  const options = { request: (_, path) => previews.ask(addressIn(path)), picture: (address) => pictures.has(address) ? address : null };
  let cards;

  function link(node, words) {
    node.classList.remove("rubric");
    node.replaceChildren(words);
  }

  function draw(node, words, address) {
    const card = previews.known(address);
    node.classList.add("rubric");
    if (card === null) link(node, words);
    else if (card?.isPicture) node.replaceChildren(rubric.drawPicture({ src: card.picture, width: card.width, height: card.height }, words, () => link(node, words)));
    else node.replaceChildren(cards.draw(previewPath(address), words, address));
  }

  async function show(node, words, address) {
    try { rubric ??= await import("./rubric.js"); } catch { return; } // it stays a link
    cards ??= new rubric.Cards(null, { ...options, onOther() {} });
    draw(node, words, address);
    if (previews.known(address) !== undefined) return;
    const card = await previews.ask(address);
    if (!card || card.isPicture) draw(node, words, address);
  }

  return {
    options,
    /** Of a page that is read: a link, until there is something to show. */
    node(address, words) {
      const node = Object.assign(element("a", "preview", words), { href: address, title: address, target: "_blank", rel: "noreferrer", draggable: false });
      show(node, words, address);
      return node;
    },
  };
}
