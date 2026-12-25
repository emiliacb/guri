/** A page of the wiki: the pages at its side, and its parts, which are messages. What a click does is in createCenter(). */
import { linksIn, when } from "/ui.js";
import { avatar } from "./avatar.js";
import { button, element } from "./element.js";
import { attend, smallField } from "./field.js";
import { icon } from "./icon.js";
import { isNew, keep } from "./keep.js";
import { markdownNodes } from "./markdown.js";
import { withHint } from "./tooltip.js";

/** Puts a button in the place of each [[name]], but not in a code. */
function linkPages(node, pages) {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walker.nextNode()) if (!walker.currentNode.parentElement.closest("code") && linksIn(walker.currentNode.data).length) texts.push(walker.currentNode);
  for (const text of texts) text.replaceWith(...text.data.split(/(\[\[[^[\]\n]+\]\])/).map((part) => {
    const [name] = linksIn(part);
    if (!name) return part;
    const isThere = pages.some(({ link }) => link === name.toLowerCase());
    return Object.assign(button("run", `stop page-link ${isThere ? "" : "missing"}`, name), { stop: `link ${name}`, title: isThere ? "" : "There is no page with this name. A click makes it" });
  }));
}

/**
 * @param {any} app
 * @param {any} navigation
 */
export function createWiki(app, navigation) {
  const { center } = navigation;
  let attended; // the field that already has the keys

  /** The pages, with the field where a name is written. */
  function treeOf(pages) {
    const made = center.naming();
    return made ? [...pages, { asked: made, depth: 0 }] : pages;
  }

  function drawTree(list, { pages, page }) {
    keep(list, treeOf(pages), {
      key: ({ asked, channel }) => asked ?? channel,
      make({ asked }) {
        if (asked) return element("div", "row naming", smallField(asked, navigation));
        return element("div", "row channel stop", button("run", "open", element("span", "name")));
      },
      update(node, row) {
        node.style.setProperty("--depth", row.depth);
        if (row.asked) return;
        const isOpen = row.channel === page?.channel;
        node.stop = `page ${row.channel}`;
        node.classList.toggle("nested", row.depth > 0);
        node.classList.toggle("current", isOpen);
        node.firstChild.ariaCurrent = isOpen ? "page" : null;
        node.firstChild.firstChild.textContent = row.depth || row.link !== "wiki" ? row.title : "Home";
      },
    });
    const input = list.querySelector(".small");
    if (input && input !== attended) attend(input);
    attended = input;
  }

  function partNode() {
    return element("section", "stop part body", element("div", "text"), element("div", "below", element("span", "face"), element("span", "quiet")));
  }

  function updatePart(node, message, pages) {
    const { author, at } = message;
    const [text, below] = node.children;
    node.stop = `message ${message.id}`;
    if (isNew(node, "text", [message.content.text, pages.map(({ link }) => link)])) {
      text.replaceChildren(...markdownNodes(message.content.text));
      linkPages(text, pages);
    }
    if (isNew(node, "who", [author, app.colorOf(author)])) below.children[0].replaceChildren(avatar(app, author));
    below.children[1].textContent = `${author}, ${when(at)}`;
  }

  return {
    /** @param {any} view what createCenter() has in shown(). The `note` goes after the parts */
    draw(node, view, note) {
      if (!node.wiki) {
        const add = Object.assign(button("run", "icon-button stop", icon("plus", { size: 15 })), { stop: "new" });
        const tree = element("nav", "pages", element("div", "row plain", element("h2", "", "Pages", element("kbd", "", "⌃X")), withHint(add, "New page")), element("div", "page-rows"));
        tree.ariaLabel = "Pages";
        node.wiki = element("div", "wiki", tree, element("article", "", element("h1"), element("div", "parts"), element("p", "quiet")));
        node.replaceChildren(node.wiki);
      }
      const [tree, article] = node.wiki.children;
      const [title, parts, doing] = article.children;
      if (note.parentNode !== article) article.append(note);
      const { page, pages } = view;
      const work = app.work(app.state.channel);
      drawTree(tree.lastChild, view);
      title.textContent = page?.title ?? "";
      keep(parts, page?.parts ?? [], { key: ({ id }) => id, make: partNode, update: (one, message) => updatePart(one, message, pages) });
      doing.hidden = !work;
      if (work && isNew(doing, "work", work.bot)) doing.replaceChildren(element("span", "pulse"), `${work.bot} is working on this page`);
    },
  };
}
