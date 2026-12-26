/** A page of the wiki: the pages at its side, and its text, which anybody can change in its place. What a click does is in createCenter(). */
import { linksIn, when } from "/ui.js";
import { createEdits } from "./edits.js";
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

  /** The headings of the page. They are at its side, and a phone has them over the text, because there the pages go below it. */
  const outlineNodes = (outline) => outline.map(({ title, depth }, i) => {
    const node = Object.assign(element("div", "row channel stop", button("run", "open", element("span", "name", title))), { stop: `heading ${i}` });
    node.classList.toggle("nested", depth > 0);
    node.style.setProperty("--depth", depth);
    return node;
  });

  const listNode = ({ title, rows }, list) => element("section", "", element("h2", "", title), ...rows.map((row, i) =>
    Object.assign(button("run", "stop linked", element("b", "", row.title), element("span", "", row.text ?? "")), { stop: `row ${list} ${i}` })));

  function pageNode() {
    const acts = element("div", "page-acts stop", Object.assign(button("run", "button small-button", "Ask an agent"), { key: "a" }), button("edit", "button small-button part-edit"));
    const body = element("section", "stop part body", Object.assign(button("run", "changed"), { key: "h", title: "What it said before" }), element("div", "text"));
    acts.stop = body.stop = "text";
    return element("div", "", element("header", "", element("h1"), acts), element("details", "outline", element("summary", "", "On this page")), body);
  }

  function drawPage(node, { text: message, title, body: { edited }, changed, agents, outline }, pages) {
    const [top, short, body] = node.children;
    const [about, text] = body.children;
    const { content } = message;
    const [ask, change] = top.lastChild.children;
    top.firstChild.textContent = title;
    body.message = message;
    if (isNew(body, "text", [content.text, content.images, pages.map(({ link }) => link)])) {
      text.replaceChildren(...messageNodes(app, content));
      linkPages(text, pages);
      [...text.children].filter(({ tagName }) => /^H\d$/.test(tagName)).forEach((heading, i) => { Object.assign(heading, { stop: `heading ${i}` }).classList.add("stop"); });
    }
    short.hidden = !outline.length;
    if (isNew(short, "rows", outline)) short.replaceChildren(short.firstChild, ...outlineNodes(outline));
    about.hidden = !changed;
    if (changed) about.textContent = `${edited ? "Changed" : "Written"} by ${changed.by}, ${when(changed.at)}`;
    about.disabled = !edited;
    change.textContent = content.text ? "Edit" : "Write the page";
    ask.hidden = !agents.length;
  }

  return {
    /** @param {any} view what createCenter() has in shown(). The `note` goes after the parts */
    draw(node, view, note) {
      if (!node.wiki) {
        const add = Object.assign(button("run", "icon-button stop", icon("plus", { size: 15 })), { stop: "new" });
        const tree = element("nav", "pages", element("div", "row plain", element("h2", "", "Pages"), withHint(add, "New page")), element("div", "page-rows"), element("div", "outline"));
        tree.ariaLabel = "Pages";
        const find = Object.assign(button("run", "find stop", icon("search", { size: 15 }), element("span", "", "Search the pages…"), element("kbd", "", "/")), { stop: "search" });
        node.wiki = element("div", "wiki", find, tree, element("article", "", element("div"), element("div", "lists"), element("div", "task-lines"), element("p", "quiet")));
        node.replaceChildren(node.wiki);
      }
      const [, tree, article] = node.wiki.children;
      const [open, lists, tasks, doing] = article.children;
      if (note.parentNode !== article) article.append(note);
      const { page, pages } = view;
      const work = app.work(app.state.channel);
      const [, rows, outline] = tree.children;
      const headings = page?.outline ?? [];
      drawTree(rows, view);
      outline.hidden = !headings.length;
      if (isNew(outline, "rows", headings)) outline.replaceChildren(element("h2", "", "On this page"), ...outlineNodes(headings));
      if (isNew(lists, "rows", page?.lists)) lists.replaceChildren(...(page?.lists ?? []).map(listNode));
      keep(open, page ? [page] : [], { key: ({ channel }) => channel, make: pageNode, update: (one) => drawPage(one, page, pages) });
      drawTasks(tasks, page?.tasks ?? [], app);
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
