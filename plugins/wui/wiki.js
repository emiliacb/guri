/** A page of the wiki: the pages at its side, and its parts, which are messages that anybody can change. What a click does is in createCenter(). */
import { linksIn, when } from "/ui.js";
import { avatar } from "./avatar.js";
import { createEdits, editsNode, updateEdits } from "./edits.js";
import { button, element } from "./element.js";
import { attend, createNaming, smallField } from "./field.js";
import { icon } from "./icon.js";
import { isNew, keep } from "./keep.js";
import { messageNodes } from "./markdown.js";
import { drawTasks } from "./tasks.js";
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
    return Object.assign(button("run", `stop page-link ${isThere ? "" : "missing"}`, isThere ? name : element("span", "", name)), { stop: `link ${name}`, title: isThere ? "" : "There is no page with this name. A click makes it" });
  }));
}

/**
 * @param {any} app
 * @param {any} navigation
 * @param {{ menu: (page: any, from: Element, own: any) => void, add: (name: string, above: any) => Promise<boolean>, redraw: () => void, close: () => void }} on `menu` shows the options of a page, and `close` gives the keys back
 */
export function createWiki(app, navigation, on) {
  const { center } = navigation;
  const clickEdits = createEdits({ app, navigation, redraw: on.redraw, close: on.close });
  const naming = createNaming(on.redraw); // a page that gets another name, or that gets one inside
  let attended; // the field that already has the keys

  /** The pages, with the field where a name is written. */
  function treeOf(pages) {
    const asked = naming.small();
    const rows = pages.map((page) => asked?.renames === page.channel ? { asked, depth: page.depth } : page);
    const above = pages.findIndex(({ channel }) => channel === asked?.inside);
    if (above >= 0) rows.splice(above + 1, 0, { asked, depth: pages[above].depth + 1 });
    const made = center.naming();
    return made ? [...rows, { asked: made, depth: 0 }] : rows;
  }

  function drawTree(list, { pages, page }) {
    keep(list, treeOf(pages), {
      key: ({ asked, channel }) => asked ?? channel,
      make({ asked }) {
        if (asked) return element("div", "row naming", smallField(asked, asked === naming.small() ? naming : navigation));
        const options = button("options", "act extra", icon("more", { size: 15 }));
        return element("div", "row channel stop", button("run", "open", element("span", "name")), element("span", "acts", withHint(options, "What to do with this page")));
      },
      update(node, row) {
        node.style.setProperty("--depth", row.depth);
        if (row.asked) return;
        const isOpen = row.channel === page?.channel;
        Object.assign(node, { stop: `page ${row.channel}`, page: row });
        node.classList.toggle("nested", row.depth > 0);
        node.classList.toggle("current", isOpen);
        node.firstChild.ariaCurrent = isOpen ? "page" : null;
        node.firstChild.firstChild.textContent = row.depth || row.link !== "wiki" ? row.title : "Home";
        node.lastChild.hidden = row.channel === null;
      },
    });
    const input = list.querySelector(".small");
    if (input && input !== attended) attend(input);
    attended = input;
  }

  function partNode() {
    const change = button("edit", "part-edit", "Edit");
    return element("section", "stop part body", element("div", "text"), element("div", "below", element("span", "face"), element("span", "quiet"), editsNode(change)));
  }

  function updatePart(node, message, pages) {
    const { author, at } = message;
    const [text, below] = node.children;
    Object.assign(node, { message, stop: `message ${message.id}` });
    if (isNew(node, "text", [message.content.text, message.content.images, pages.map(({ link }) => link)])) {
      text.replaceChildren(...messageNodes(app, message.content));
      linkPages(text, pages);
    }
    if (isNew(node, "who", [author, app.colorOf(author)])) below.children[0].replaceChildren(avatar(app, author));
    below.children[1].textContent = `${author}, ${when(at)}`;
    updateEdits(below.querySelector(".edits"), message);
  }

  return {
    /** @param {any} view what createCenter() has in shown(). The `note` goes after the parts */
    draw(node, view, note) {
      if (!node.wiki) {
        const add = Object.assign(button("run", "icon-button stop", icon("plus", { size: 15 })), { stop: "new" });
        const tree = element("nav", "pages", element("div", "row plain", element("h2", "", "Pages", element("kbd", "", "⌃X")), withHint(add, "New page")), element("div", "page-rows"));
        tree.ariaLabel = "Pages";
        node.wiki = element("div", "wiki", tree, element("article", "", element("h1"), element("div", "parts"), element("div", "task-lines"), element("p", "quiet")));
        node.replaceChildren(node.wiki);
      }
      const [tree, article] = node.wiki.children;
      const [title, parts, tasks, doing] = article.children;
      if (note.parentNode !== article) article.append(note);
      const { page, pages } = view;
      const work = app.work(app.state.channel);
      drawTree(tree.lastChild, view);
      title.textContent = page?.title ?? "";
      keep(parts, page?.parts ?? [], { key: ({ id }) => id, make: partNode, update: (one, message) => updatePart(one, message, pages) });
      drawTasks(tasks, page?.tasks ?? [], app);
      doing.hidden = !work;
      if (work && isNew(doing, "work", work.bot)) doing.replaceChildren(element("span", "pulse"), `${work.bot} is working on this page`);
    },
    /** @returns {boolean} whether the button was of a page or of a part */
    click(pressed) {
      const { message } = pressed.closest(".part") ?? {};
      const { page } = pressed.closest(".row") ?? {};
      if (message) return clickEdits(pressed, message);
      if (pressed.act !== "options") return false;
      on.menu(page, pressed, {
        create: () => naming.ask({ inside: page.channel, start: "", hint: "name of the page", save: (name) => on.add(name, { name: app.placeName(page.channel) }) }),
        rename: () => naming.ask({ renames: page.channel, start: page.name, hint: "name of the page", save: (name) => navigation.edit("PATCH /channels/:channel", { channel: page.channel, name }) }),
      });
      return true;
    },
  };
}
