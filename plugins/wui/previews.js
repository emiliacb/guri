/** What the addresses of a page and of a message show, drawn by Rubric where the page is written and where it is read. */
import { addressIn, completeLink, createPreviews, embedAsked, leadsToPicture, markChosen, previewPath, wordsAsked } from "/ui.js";
import { element } from "./element.js";
import { createDrawn } from "./embeds.js";

const NEAR = 1_000; // pixels out of the screen
const KEPT = 100; // pictures that are not asked for again
const VIDEO = /\.(?:mp4|m4v|webm|mov)(?:[?#]|$)/i; // one that looks like a video has its space before, as a picture
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const stills = new Map(); // by the address of a still picture, the one that moves, which takes its place when it is pressed

addEventListener("click", (event) => {
  const [image] = event.composedPath();
  const moves = stills.get(image.src);
  if (!moves) return;
  event.preventDefault(); // it does not follow its link yet
  event.stopPropagation();
  image.src = moves;
  image.classList.remove("still");
  image.removeAttribute("title");
}, true);

let rubric; // what draws them

const all = new WeakMap(); // the pages and the messages of an app have the same ones, so nothing is asked twice

export function createPagePreviews(app) {
  if (!all.has(app)) all.set(app, create(app));
  return all.get(app);
}

function create(app) {
  const pictures = new Map(); // by what they are of, the addresses of what arrived, and the only ones that are loaded
  let cards;
  const keep = (type, data) => URL.createObjectURL(new Blob([Uint8Array.fromBase64(data)], { type }));

  function forget(of) {
    for (const address of pictures.get(of)) {
      URL.revokeObjectURL(address);
      stills.delete(address);
    }
    pictures.delete(of);
    previews.forget(of);
    cards = undefined; // it would draw the address that is not there
  }

  const previews = createPreviews(app, {
    prepare(of, { picture, ...card }) {
      if (!picture) return card;
      const { type, data, still, width, height } = picture;
      let address = keep(type, data);
      if (still && calm.matches) {
        const moves = address;
        address = keep("image/webp", still);
        stills.set(address, moves);
      }
      pictures.set(of, [address, stills.get(address)].filter(Boolean));
      if (pictures.size > KEPT) forget(pictures.keys().next().value);
      return { ...card, picture: address, width, height };
    },
  });
  /** What createEditor() needs to show them, and to complete the links. */
  const options = {
    request(_, path) {
      const marked = markChosen(app, path);
      if (marked) return marked;
      const [words, embed] = [wordsAsked(path), embedAsked(path)];
      if (embed !== undefined) return Promise.resolve({ title: embed, isDrawn: true });
      if (words !== undefined) return completeLink(app, words);
      return previews.ask(addressIn(path)).then((card) => card?.plays ? { ...card, isDrawn: true } : card); // Rubric has no player
    },
    picture: (address) => [...pictures.values()].flat().includes(address) ? address : null,
    drawn: (path) => drawnOf(path),
  };

  function link(node, words) {
    node.classList.remove("rubric");
    node.replaceChildren(words);
  }

  /** The player of the browser, which asks for nothing until it is played. */
  function player(address, words = address) {
    const video = Object.assign(element("video"), { controls: true, preload: "none", src: address, ariaLabel: words });
    video.setAttribute("part", "video"); // a card of Rubric has its own styles
    video.onerror = () => video.replaceWith(newLink(address, words));
    return video;
  }

  /** What is in the place of a card that Rubric does not draw. */
  const drawnOf = (path, where) => embedAsked(path) === undefined ? player(addressIn(path)) : drawn.node(path, where);

  function draw(node, words, address) {
    const card = previews.known(address);
    node.classList.add("rubric");
    if (card === null) link(node, words);
    else if (card?.plays) {
      node.removeAttribute("href"); // a press on it is of the player
      node.replaceChildren(player(address, words));
    }
    else if (card?.isPicture) {
      const image = rubric.drawPicture({ src: card.picture, width: card.width, height: card.height }, words, () => link(node, words));
      if (stills.has(card.picture)) Object.assign(image, { className: `${image.className} still`, title: "Press to play" });
      node.replaceChildren(image);
    }
    else node.replaceChildren((cards ??= new rubric.Cards(null, { ...options, onOther() {} })).draw(previewPath(address), words, address));
  }

  const newLink = (address, words) => Object.assign(element("a", "preview", words), { href: address, title: address, target: "_blank", rel: "noreferrer", draggable: false });

  /** @param {(change: () => void) => void} [change] does what changes the height of what arrives */
  async function show(node, words, address, change = (does) => does()) {
    if (!rubric) try { rubric = await import("./rubric.js"); } catch { return change(() => link(node, words)); }
    const isKnown = previews.known(address) !== undefined;
    if (isKnown || !node.classList.contains("frame")) draw(node, words, address);
    if (isKnown) return;
    const card = await previews.ask(address);
    if (!card || card.isPicture || card.plays || node.classList.contains("frame")) change(() => draw(node, words, address));
  }

  const all = {
    options,
    /** Of the field of a page. */
    inPage: { ...options, drawn: (path) => drawnOf(path, { inPage: true }) },
    /** Goes to a page, from what is shown of another one. */
    follow: (_link) => {},
    update: () => drawn.update(),
    /** Of a page that is read: a link, until there is something to show. */
    node(address, words) {
      const node = newLink(address, words);
      show(node, words, address);
      return node;
    },
    /**
     * The ones of a conversation. Each one is only asked for near the screen, and has its space before.
     * @param {HTMLElement} scroll
     * @param {(node: HTMLElement, change: () => void) => void} hold does a change of a node, and what is read stays where it is
     */
    inMessages(scroll, hold) {
      const near = new IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries) {
          if (!isIntersecting) continue;
          near.unobserve(target);
          target.load();
        }
      }, { root: scroll, rootMargin: `${NEAR}px 0px` });

      function arrive(node, change) {
        const { top, bottom } = scroll.getBoundingClientRect();
        const box = node.getBoundingClientRect();
        const isSeen = box.bottom > top && box.top < bottom;
        hold(node, () => {
          change();
          node.classList.remove("waits");
          if (!isSeen || !node.querySelector("img")) node.classList.remove("frame"); // a lower picture leaves its space, and does not move what is seen
        });
      }

      return {
        all,
        hasLinks: true,
        node(address, words) {
          const node = newLink(address, words);
          node.dataset.words = words; // what turns.js says of it, once the link is a card or a picture
          if (previews.known(address) !== undefined) {
            show(node, words, address);
            return node;
          }
          node.classList.add("waits");
          node.classList.toggle("frame", leadsToPicture(address) || VIDEO.test(address));
          node.load = () => show(node, words, address, (change) => arrive(node, change)).then(() => node.classList.remove("waits"));
          near.observe(node);
          return node;
        },
      };
    },
  };
  const drawn = createDrawn(app, all);
  return all;
}
