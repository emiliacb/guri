/** What ![[page]] shows: the page or a part of it, with a line at its left and a button that opens it. */
import { embedAsked, embedsOf, embedsVersion, pagesOf } from "/ui.js";
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";
import { linkPages, messageNodes } from "./markdown.js";

/** What linkPages() needs to show them. @param {any} app @param {any} embeds what embedsOf() gives @param {any} previews of the text that has them */
const drawing = (app, embeds, previews) => ({
  own: embeds.own,
  node(link) {
    const { isLink, isMissing, title, text, images, inside } = embeds.find(link);
    if (isLink) return undefined;
    if (isMissing) return element("span", "embed quiet", `“${link.to}” was not found`);
    const label = `Open ${link.to}`;
    const open = Object.assign(button("run", "icon-button open", icon("arrow-right")), { to: link.to, ariaLabel: label, title: label });
    const words = element("div", "text", ...(text ? messageNodes(app, { text, images }, previews) : []));
    if (inside) linkPages(words, pagesOf(app), drawing(app, inside, previews));
    return element("section", "embed", open, title ? element("b", "embed-title", title) : "", words);
  },
});

/** What is in one attends its own clicks: around it there can be a page, a message or the shadow of a field. */
function attend(node, previews) {
  node.addEventListener("click", (event) => {
    const to = event.target.closest?.("button")?.to;
    if (to === undefined) return;
    event.stopPropagation();
    previews.follow(to);
  });
}

/** The links of a text, and what it shows of other pages. @param {{ inPage?: boolean }} [where] as embedsOf() takes it @returns {HTMLButtonElement[]} as linkPages() */
export function linkAndEmbed(app, node, previews, where) {
  const links = linkPages(node, pagesOf(app), drawing(app, embedsOf(app, where), previews));
  for (const one of node.querySelectorAll(".embed")) if (!one.parentElement.closest(".embed")) attend(one, previews.all ?? previews);
  return links;
}

/** What else changes a text, for isNew(). */
export const shownIn = (app, text) => text?.includes("![[") ? [embedsVersion(app), pagesOf(app)?.map(({ link }) => link)] : 0;

let sheet; // the styles of the page, for what is in the shadow of a field

function styles() {
  if (sheet) return sheet;
  sheet = new CSSStyleSheet();
  sheet.replaceSync([...document.styleSheets].flatMap(({ cssRules }) => [...cssRules]).map(({ cssText }) => cssText).join("\n"));
  return sheet;
}

/** The ones of the fields of Rubric, which asks for each one once. */
export function createDrawn(app, previews) {
  const all = new Set();

  function draw({ host, asked, inPage }) {
    if (!isNew(host, "text", [embedsVersion(app), pagesOf(app)?.map(({ link }) => link), app.state.channel])) return;
    const words = element("div", "text", element("p", "", `![[${asked}]]`));
    linkAndEmbed(app, words, previews, { inPage });
    // The tooltip of the page is not found by its id from inside the shadow of a field.
    for (const link of words.querySelectorAll(".page-link")) link.title = link.parentElement.payload.text;
    if (!words.querySelector(".embed")) attend(words, previews);
    host.shadowRoot.replaceChildren(inPage ? element("div", "wiki", words) : words); // with the letters of where it is
  }

  return {
    /** @param {{ inPage?: boolean }} [where] */
    node(path, { inPage = false } = {}) {
      const host = element("div");
      host.attachShadow({ mode: "open" }).adoptedStyleSheets = [styles()];
      const one = { host, asked: embedAsked(path), inPage };
      all.add(one);
      draw(one);
      return host;
    },
    update() {
      for (const one of all) if (one.host.isConnected) draw(one); else all.delete(one);
    },
  };
}
