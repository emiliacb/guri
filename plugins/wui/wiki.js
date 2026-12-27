/** A page of the wiki: its text, which anybody can change in its place. What a click does is in createCenter(). */
import { createWriting, linksIn, pageOf } from "/ui.js";
import { drawChats } from "./chats.js";
import { plain, wrapped } from "./dialog.js";
import { button, element } from "./element.js";
import { createPageBar } from "./format.js";
import { icon } from "./icon.js";
import { isNew, keep } from "./keep.js";
import { messageNodes } from "./markdown.js";
import { openMenu } from "./menu.js";
import { createPagePreviews } from "./previews.js";
import { withHint } from "./tooltip.js";
import { createWriter } from "./writer.js";

/** The words under a node that are seen, each one with where it is. */
function wordsIn(node) {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const all = [];
  while (walker.nextNode()) if (walker.currentNode.data.trim()) all.push(walker.currentNode);
  return all;
}

function topOf(words) {
  const range = document.createRange();
  range.selectNodeContents(words);
  return range.getBoundingClientRect().top;
}

/** Remembers what is read in the text of a page that is scrolled. What it returns moves the scroll so that it is in the same place of the screen, there or in the field. */
function holdPlace(text, writer) {
  const page = text.closest(".page");
  if (!page?.scrollTop || !text.checkVisibility()) return () => {};
  const all = wordsIn(text);
  const from = page.getBoundingClientRect().top + page.clientHeight / 4; // the title and the bar will cover what is above
  const at = all.findIndex((words) => topOf(words) >= from);
  if (at < 0) return () => {};
  const start = all[at].data.trim().split("\n")[0].slice(0, 40);
  const isSame = ({ data }) => data.includes(start);
  const before = all.slice(0, at).filter(isSame).length;
  const top = topOf(all[at]);
  return () => {
    const now = wordsIn(text.checkVisibility() ? text : writer).filter(isSame)[before];
    if (now) page.scrollTop += topOf(now) - top;
  };
}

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
 * @param {{ redraw: () => void, close: () => void }} on `close` gives the keys back
 */
export function createWiki(app, navigation, on) {
  const { center } = navigation;
  const previews = createPagePreviews(app);
  const field = createWriter({
    previews,
    wrote: () => writing.wrote(), press: (key) => writing.press(key), redraw: on.redraw,
    follow: (link) => writing.follow(link, (address) => window.open(address, "_blank", "noopener")),
    fail(problem) {
      app.state.notice = problem;
      on.redraw();
    },
  });
  const writing = createWriting({ app, center, field, redraw: on.redraw });

  /** The headings of the page, which a phone has over the text. On a wide screen they are below the pages, in the left bar. */
  const outlineNodes = (outline) => outline.map(({ title, depth }, i) => {
    const node = Object.assign(element("div", "row channel stop", button("run", "open", element("span", "name", title))), { stop: `heading ${i}` });
    node.classList.toggle("nested", depth > 0);
    node.style.setProperty("--depth", depth);
    return node;
  });

  const listNode = ({ title, rows }, list) => element("section", "", element("h2", "", title), ...rows.map((row, i) =>
    Object.assign(button("run", "stop linked", element("b", "", row.title), row.text ? element("span", "", row.text) : ""), { stop: `row ${list} ${i}`, title: row.title })));

  function pageNode() {
    const saves = element("div", "saves", Object.assign(plain("button small-button", "Cancel"), { act: "cancel" }), wrapped("ui-button", Object.assign(plain("button small-button primary", "Save"), { act: "save" })));
    const mode = button("mode", "button small-button mode", element("span"), icon("chevron-down", { size: 12 }));
    mode.setAttribute("aria-haspopup", "menu");
    const acts = element("div", "page-acts stop", saves, withHint(mode, "How you see this page"));
    const late = element("div", "late", Object.assign(element("p", "problem"), { role: "alert" }), Object.assign(element("div", "fits"), { role: "listbox", ariaLabel: "Pages that fit" }));
    late.addEventListener("mousedown", (event) => event.preventDefault()); // the keys stay in the field, or its names would go away before the click
    const body = element("section", "stop part body", element("div", "text"), element("div", "writer"), element("div", "about", Object.assign(button("run", "changed"), { key: "h", title: "What it said before" }), Object.assign(button("run", "changed verify", "Verify"), { key: "v", title: "Say that all of it is still right" })), late);
    body.write = writing.start;
    acts.stop = body.stop = "text";
    const archived = element("p", "archived stop quiet", element("span", "", "This page is archived."), button("run", "button small-button", "Bring it back"));
    archived.stop = "restore";
    const bar = createPageBar(field);
    const header = Object.assign(element("header", "", element("h1"), acts, bar.node), { bar });
    new ResizeObserver(() => header.closest(".page")?.style.setProperty("--top", `${header.offsetHeight}px`)).observe(header); // what is written is never below it
    return element("div", "", header, archived, element("details", "outline", element("summary", "", "On this page")), body);
  }

  /** What went wrong, or the pages that complete a link, in the same place. */
  function drawLate(node, problem, fits, chosen) {
    const [wrong, list] = node.children;
    if (isNew(wrong, "problem", problem)) wrong.textContent = problem;
    if (!isNew(list, "fits", [fits.map(({ title }) => title), chosen])) return;
    list.replaceChildren(...fits.map(({ title }, i) => Object.assign(button("fit", "button small-button", title), { role: "option", ariaSelected: String(i === chosen), i })));
    if (fits.length) list.scrollLeft = list.children[chosen].offsetLeft - list.offsetLeft; // scrollIntoView() would move the page too
  }

  function drawPage(node, { text: message, title, mode, body: { edited }, about, outline, archived: gone }, pages) {
    const [top, archived, short, body] = node.children;
    archived.hidden = !gone;
    const [text, writer, foot, late] = body.children;
    const [says, verify] = foot.children;
    field.goesIn(writer);
    const { isOpen, isHalf, canVerify, problem, fits, chosen, text: words } = writing.update(message, mode);
    const content = { ...message.content, text: words };
    const place = mode === "preview" ? () => {} : holdPlace(text, writer);
    body.classList.toggle("writable", isOpen);
    body.classList.toggle("writing", isHalf);
    writer.toggleAttribute("data-empty", !content.text);
    drawLate(late, problem, fits, chosen);
    top.querySelector(".saves").classList.toggle("needed", isHalf);
    top.querySelector(".mode span").textContent = center.modes.find(({ name }) => name === mode).title;
    top.firstChild.textContent = title;
    top.bar.node.classList.toggle("away", mode === "preview");
    if (mode !== "preview") top.bar.update();
    body.message = message;
    if (!isOpen && isNew(body, "text", [content.text, content.images, pages.map(({ link }) => link)])) {
      text.replaceChildren(...messageNodes(app, content, previews));
      linkPages(text, pages);
      [...text.children].filter(({ tagName }) => /^H\d$/.test(tagName)).forEach((heading, i) => { Object.assign(heading, { stop: `heading ${i}` }).classList.add("stop"); });
    }
    short.hidden = !outline.length;
    if (isNew(short, "rows", outline)) short.replaceChildren(short.firstChild, ...outlineNodes(outline));
    foot.hidden = !message.content.text;
    says.textContent = about;
    says.disabled = !edited;
    verify.hidden = !canVerify;
    place();
  }

  function openModes(from) {
    const { page } = center.shown();
    const modes = center.modes.map(({ name, title }) => ({ title, checked: name === page.mode, run() { center.show(name); on.redraw(); } }));
    openMenu("How you see this page", [[{ inside: modes, flat: true }]], from, { from, close: on.close });
  }

  return {
    /** The line of a heading in the field, if that is what is seen. */
    heading: (i) => field.isReady() && center.shown().page?.mode !== "preview" ? field.heading(i) : undefined,
    /** @param {any} view what createCenter() has in shown(). The `note` goes after the text */
    draw(node, view, note) {
      if (!node.wiki) {
        node.wiki = element("div", "wiki", element("article", "", element("div"), element("div", "goal-lines"), element("p", "quiet"), element("div", "lists")));
        node.replaceChildren(node.wiki);
      }
      const [article] = node.wiki.children;
      if (note.parentNode !== article) article.firstChild.after(note);
      const [open, , chats, doing, lists] = article.children;
      const { page, pages } = view;
      const work = app.work(app.state.channel);
      if (isNew(lists, "rows", page?.lists)) lists.replaceChildren(...(page?.lists ?? []).map(listNode));
      keep(open, page ? [page] : [], { key: ({ channel }) => channel, make: pageNode, update: (one) => drawPage(one, page, pages) });
      drawChats(chats, page?.chats ?? [], app);
      doing.hidden = !work;
      if (work && isNew(doing, "work", work.bot)) doing.replaceChildren(element("span", "pulse"), `${work.bot} is working on this page`);
    },
    /** @returns {boolean} whether the button was of a page */
    click(pressed) {
      if (["mode", "save", "cancel"].includes(pressed.act)) {
        if (pressed.act === "mode") openModes(pressed);
        else writing[pressed.act](center.shown().page.text);
        if (pressed.act === "cancel") on.close();
        return true;
      }
      if (pressed.act === "fit") {
        writing.complete(pressed.i);
        return true;
      }
      return false;
    },
  };
}
