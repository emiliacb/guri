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

  /** The titles of the page: a list at its side, or a button with it when there is no room. */
  const titles = Object.assign(element("div", "outline"), { role: "navigation" }); // a nav would be taken for a sidebar
  const list = element("div", "outline-list");
  const opener = button("outline", "outline-button", icon("list", { size: 16 }));
  opener.ariaLabel = titles.ariaLabel = "On this page";
  opener.setAttribute("aria-haspopup", "menu");
  titles.append(withHint(opener, "On this page"), element("h2", "", "On this page"), list);
  let outline = [];
  let read = 0;

  const titleNode = ({ title, depth }, i) => {
    const node = Object.assign(element("div", "stop", button("run", "outline-title", title)), { stop: `heading ${i}` });
    node.style.setProperty("--depth", depth);
    return node;
  };

  /** The titles of the text, as it is seen: in the field or read. */
  function headings() {
    const isWritten = field.isReady() && center.shown()?.page?.mode !== "preview";
    return isWritten ? field.headings() : [...titles.parentNode?.querySelectorAll(".text > .stop") ?? []];
  }

  /** Marks the title that is read. */
  function mark() {
    const page = titles.closest(".page");
    const all = page && !titles.hidden ? headings() : [];
    if (!all.length) return;
    const top = page.getBoundingClientRect().top + (parseFloat(getComputedStyle(page).scrollPaddingTop) || 0) + 48; // under what stays over the text
    const isEnd = page.scrollHeight - page.clientHeight - page.scrollTop < 1;
    read = center.reading(Math.max(0, all.findLastIndex((one) => one.getBoundingClientRect().top <= top)), all.length, isEnd, page.scrollTop > 0);
    [...list.children].forEach((one, i) => {
      one.classList.toggle("reading", i === read);
      one.firstChild.ariaCurrent = i === read ? "location" : null;
    });
    const now = list.children[read];
    if (now) list.scrollTop = Math.min(Math.max(list.scrollTop, now.offsetTop + now.offsetHeight - list.clientHeight), now.offsetTop); // scrollIntoView() would move the page too
  }

  function openTitles(from) {
    const indent = String.fromCharCode(8195); // a space that a menu does not take away
    const items = outline.map(({ title, depth }, i) => ({ title: indent.repeat(depth) + title, checked: i === read, run() { center.run(`heading ${i}`); on.reveal(`heading ${i}`); on.redraw(); } }));
    openMenu("On this page", [items], from, { from, close: on.close });
  }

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
    return element("div", "", header, archived, body);
  }

  /** What went wrong, or the pages that complete a link, in the same place. */
  function drawLate(node, problem, fits, chosen) {
    const [wrong, list] = node.children;
    if (isNew(wrong, "problem", problem)) wrong.textContent = problem;
    if (!isNew(list, "fits", [fits.map(({ title }) => title), chosen])) return;
    list.replaceChildren(...fits.map(({ title }, i) => Object.assign(button("fit", "button small-button", title), { role: "option", ariaSelected: String(i === chosen), i })));
    if (fits.length) list.scrollLeft = list.children[chosen].offsetLeft - list.offsetLeft; // scrollIntoView() would move the page too
  }

  function drawPage(node, { text: message, title, mode, body: { edited }, about, archived: gone }, pages) {
    const [top, archived, body] = node.children;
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
    headings,
    mark,
    /** @param {any} view what createCenter() has in shown(). The `note` goes after the text */
    draw(node, view, note) {
      if (!node.wiki) {
        node.wiki = element("div", "wiki", element("article", "", element("div"), element("div", "goal-lines"), element("p", "quiet"), element("div", "lists")));
        node.wiki.append(titles);
        node.replaceChildren(node.wiki);
        new ResizeObserver(mark).observe(node.wiki.firstChild);
      }
      const [article] = node.wiki.children;
      if (note.parentNode !== article) article.firstChild.after(note);
      const [open, , chats, doing, lists] = article.children;
      const { page, pages } = view;
      const work = app.work(app.state.channel);
      if (isNew(lists, "rows", page?.lists)) lists.replaceChildren(...(page?.lists ?? []).map(listNode));
      keep(open, page ? [page] : [], { key: ({ channel }) => channel, make: pageNode, update: (one) => drawPage(one, page, pages) });
      outline = page?.outline ?? [];
      titles.hidden = !outline.length;
      if (isNew(titles, "rows", outline)) list.replaceChildren(...outline.map(titleNode));
      drawChats(chats, page?.chats ?? [], app);
      requestAnimationFrame(mark);
      doing.hidden = !work;
      if (work && isNew(doing, "work", work.bot)) doing.replaceChildren(element("span", "pulse"), `${work.bot} is working on this page`);
    },
    /** @returns {boolean} whether the button was of a page */
    click(pressed) {
      if (pressed.act === "outline") {
        openTitles(pressed);
        return true;
      }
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
