/** What the addresses of a page and of a message show, drawn by Rubric where the page is written and where it is read. */
import { addressIn, completeLink, createPreviews, embedAsked, leadsToPicture, markChosen, previewPath, wordsAsked } from "/ui.js";
import { element } from "./element.js";
import { createDrawn } from "./embeds.js";

const NEAR = 1_000; // pixels out of the screen
const KEPT = 30; // previews whose pictures nothing on the page shows
const MORE = 10; // how many arrive before it is looked at again, which goes through the whole page
const VIDEO = /\.(?:mp4|m4v|webm|mov)(?:[?#]|$)/i; // one that looks like a video has its space before, as a picture
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const stills = new Map(); // by the address of a still picture, what gives the one that moves, which takes its place when it is pressed

addEventListener("click", async (event) => {
  const [image] = event.composedPath();
  const find = stills.get(image.src);
  if (!find) return;
  event.preventDefault(); // it does not follow its link yet
  event.stopPropagation();
  const moves = await find();
  if (!moves) return;
  image.src = moves;
  image.classList.remove("still");
  image.removeAttribute("title");
}, true);

let rubric; // what draws them

/** The addresses of the images under a node, also the ones in the shadow of a card or of a page inside of another one. */
const imagesIn = (node) => [...node.querySelectorAll("*")].flatMap((one) => one.shadowRoot ? imagesIn(one.shadowRoot) : one.localName === "img" ? [one.src] : []);

const all = new WeakMap(); // the pages and the messages of an app have the same ones, so nothing is asked twice

export function createPagePreviews(app) {
  if (!all.has(app)) all.set(app, create(app));
  return all.get(app);
}

function create(app) {
  const pictures = new Set(); // the addresses of what arrived, and the only ones that are loaded
  const arrived = new Map(); // by the address of a preview, the ones of its pictures
  const moving = new Map(); // by the address of a still picture, the one that moves
  const written = new Set(); // the previews of the field of a page, which remembers the addresses of their pictures until it is closed
  let most = KEPT;
  let cards; // what Rubric draws, which remembers each card
  function keep(type, data) {
    const address = URL.createObjectURL(new Blob([Uint8Array.fromBase64(data)], { type }));
    pictures.add(address);
    return address;
  }
  /** Lets go the pictures that nothing shows since longer ago. Their previews are asked for again when they are seen. */
  function release() {
    if (arrived.size <= most) return;
    const shown = new Set(imagesIn(document));
    const unseen = [];
    for (const [address, all] of [...arrived]) {
      if (!written.has(address) && !all.some((one) => shown.has(one))) {
        unseen.push([address, all]);
        continue;
      }
      arrived.delete(address); // the last one that was seen goes last
      arrived.set(address, all);
    }
    for (const [address, all] of unseen.slice(0, -KEPT)) {
      arrived.delete(address);
      previews.forget(address);
      cards = undefined;
      for (const one of all) {
        pictures.delete(one);
        moving.delete(one);
        URL.revokeObjectURL(one);
      }
    }
    most = arrived.size + MORE;
  }

  const previews = createPreviews(app, {
    prepare(of, { picture, ...card }) {
      if (!picture) return card;
      const { type, data, still, width, height } = picture;
      let address = keep(type, data);
      const all = [address];
      if (still && calm.matches) {
        const moves = address;
        address = keep("image/webp", still);
        moving.set(address, moves);
        stills.set(address, async () => moving.get((await previews.ask(of))?.picture)); // a message that is kept out of the page can show a still whose pictures were let go
        all.push(address);
      }
      release(); // before this one is among them, as nothing shows it yet
      arrived.set(of, all);
      return { ...card, picture: address, width, height };
    },
  });
  /** What createEditor() needs to show them, and to complete the links. */
  const options = {
    request: (_, path) => ask(path),
    picture: (address) => pictures.has(address) ? address : null,
    drawn: (path) => drawnOf(path),
  };

  function ask(path, isWritten) {
    const marked = markChosen(app, path);
    if (marked) return marked;
    const [words, embed] = [wordsAsked(path), embedAsked(path)];
    if (embed !== undefined) return Promise.resolve({ title: embed, isDrawn: true });
    if (words !== undefined) return completeLink(app, words);
    const address = addressIn(path);
    if (isWritten) written.add(address);
    return previews.ask(address).then((card) => card?.plays ? { ...card, isDrawn: true } : card); // Rubric has no player
  }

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
    inPage: { ...options, request: (_, path) => ask(path, true), drawn: (path) => drawnOf(path, { inPage: true }) },
    known: previews.known,
    /** That field was closed. */
    leavePage: () => written.clear(),
    /** Goes to a page, from what is shown of another one. */
    follow: (_link) => {},
    update: () => drawn.update(),
    /** Of a page that is read: a link, until there is something to show. */
    node(address, words) {
      const node = newLink(address, words);
      void show(node, words, address);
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
            void show(node, words, address);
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
