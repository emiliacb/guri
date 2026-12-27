/** A page of the wiki: the pages at its side, and its text, which anybody can change in its place. What a click does is in createCenter(). */
import { linksIn, pageOf, when } from "/ui.js";
import { createEdits } from "./edits.js";
import { button, element } from "./element.js";
import { attend, createNaming, smallField } from "./field.js";
import { icon } from "./icon.js";
import { isNew, keep } from "./keep.js";
import { messageNodes } from "./markdown.js";
import { drawChats } from "./chats.js";
import { withHint } from "./tooltip.js";

/** Puts a button in the place of each [[name]], but not in a code. */
function linkPages(node, pages) {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walker.nextNode()) if (!walker.currentNode.parentElement.closest("code") && linksIn(walker.currentNode.data).length) texts.push(walker.currentNode);
  for (const text of texts) text.replaceWith(...text.data.split(/(\[\[[^[\]\n]+\]\])/).map((part) => {
    const [name] = linksIn(part);
    if (!name) return part;
    const isThere = pageOf(pages, name);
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

  /** The headings of the page. They are at its side, and a phone has them over the text, because there the pages go below it. */
  const outlineNodes = (outline) => outline.map(({ title, depth }, i) => {
    const node = Object.assign(element("div", "row channel stop", button("run", "open", element("span", "name", title))), { stop: `heading ${i}` });
    node.classList.toggle("nested", depth > 0);
    node.style.setProperty("--depth", depth);
    return node;
  });

  const listNode = ({ title, rows }, list) => element("section", "", element("h2", "", title), ...rows.map((row, i) =>
    Object.assign(button("run", "stop linked", element("b", "", row.title), row.text ? element("span", "", row.text) : ""), { stop: `row ${list} ${i}`, title: row.title })));

  function pageNode() {
    const acts = element("div", "page-acts stop", button("edit", "button small-button part-edit", "Edit"));
    const body = element("section", "stop part body", Object.assign(button("run", "changed"), { key: "h", title: "What it said before" }), element("div", "text"));
    acts.stop = body.stop = "text";
    const archived = element("p", "archived stop quiet", element("span", "", "This page is archived."), button("run", "button small-button", "Bring it back"));
    archived.stop = "restore";
    return element("div", "", element("header", "", element("h1"), acts), archived, element("details", "outline", element("summary", "", "On this page")), body);
  }

  function drawPage(node, { text: message, title, body: { edited }, changed, outline, archived: gone }, pages) {
    const [top, archived, short, body] = node.children;
    archived.hidden = !gone;
    const [about, text] = body.children;
    const { content } = message;
    top.firstChild.textContent = title;
    body.message = message;
    if (isNew(body, "text", [content.text, content.images, pages.map(({ link }) => link)])) {
      text.replaceChildren(...messageNodes(app, content));
      linkPages(text, pages);
      [...text.children].filter(({ tagName }) => /^H\d$/.test(tagName)).forEach((heading, i) => { Object.assign(heading, { stop: `heading ${i}` }).classList.add("stop"); });
    }
    short.hidden = !outline.length;
    if (isNew(short, "rows", outline)) short.replaceChildren(short.firstChild, ...outlineNodes(outline));
    about.inert = !changed; // its room is there, or the first text would go down when it is saved
    about.textContent = changed ? `${edited ? "Changed" : "Written"} by ${changed.by}, ${when(changed.at)}` : "\xa0";
    about.disabled = !edited;
  }

  return {
    /** @param {any} view what createCenter() has in shown(). The `note` goes after the text */
    draw(node, view, note) {
      if (!node.wiki) {
        const add = Object.assign(button("run", "icon-button stop", icon("plus", { size: 15 })), { stop: "new" });
        const tree = element("nav", "pages", element("div", "row plain", element("h2", "", "Pages"), withHint(add, "New page")), element("div", "page-rows"), element("div", "outline"));
        tree.ariaLabel = "Pages";
        node.wiki = element("div", "wiki", tree, element("article", "", element("div"), element("div", "goal-lines"), element("p", "quiet"), element("div", "lists")));
        node.replaceChildren(node.wiki);
      }
      const [tree, article] = node.wiki.children;
      if (note.parentNode !== article) article.firstChild.after(note);
      const [open, , chats, doing, lists] = article.children;
      const { page, pages } = view;
      const work = app.work(app.state.channel);
      const [, rows, outline] = tree.children;
      const headings = page?.outline ?? [];
      drawTree(rows, view);
      outline.hidden = !headings.length;
      if (isNew(outline, "rows", headings)) outline.replaceChildren(element("h2", "", "On this page"), ...outlineNodes(headings));
      if (isNew(lists, "rows", page?.lists)) lists.replaceChildren(...(page?.lists ?? []).map(listNode));
      keep(open, page ? [page] : [], { key: ({ channel }) => channel, make: pageNode, update: (one) => drawPage(one, page, pages) });
      drawChats(chats, page?.chats ?? [], app);
      doing.hidden = !work;
      if (work && isNew(doing, "work", work.bot)) doing.replaceChildren(element("span", "pulse"), `${work.bot} is working on this page`);
    },
    /** @returns {boolean} whether the button was of a page */
    click(pressed) {
      const { page } = pressed.closest(".row") ?? {};
      if (pressed.act === "edit") {
        const body = pressed.closest("header").parentNode.lastChild;
        return clickEdits({ act: "edit", closest: () => body }, body.message);
      }
      if (pressed.act !== "options") return false;
      on.menu(page, pressed, {
        create: () => naming.ask({ inside: page.channel, start: "", hint: "name of the page", save: (name) => on.add(name, { name: app.placeName(page.channel) }) }),
        rename: () => naming.ask({ renames: page.channel, start: page.name, hint: "name of the page", save: (name) => navigation.edit("PATCH /channels/:channel", { channel: page.channel, name }) }),
      });
      return true;
    },
  };
}
