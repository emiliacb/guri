/** A page of the wiki: its text, which anybody can change in its place. What a click does is in createCenter(). */
import { createWriting } from "/ui.js";
import { drawChats } from "./chats.js";
import { plain, wrapped } from "./dialog.js";
import { button, element, named } from "./element.js";
import { createPageBar } from "./format.js";
import { icon } from "./icon.js";
import { isNew, keep } from "./keep.js";
import { linkAndEmbed, shownIn } from "./embeds.js";
import { withHint } from "./tooltip.js";
import { messageNodes } from "./markdown.js";
import { openMenu } from "./menu.js";
import { createPagePreviews } from "./previews.js";
import { createWriter } from "./writer.js";

const CLOSED = "guri.titles-closed"; // there while the person has the titles closed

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

/**
 * @param {any} app
 * @param {any} navigation
 * @param {{ redraw: () => void, close: () => void }} on `close` gives the keys back
 */
export function createWiki(app, navigation, on) {
  const { center } = navigation;
  const previews = createPagePreviews(app);
  previews.follow = (link) => {
    center.follow(link);
    on.redraw();
  };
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

  /** The titles of the page: a list at its side, which its button closes, or a menu of that button when there is no room. */
  const titles = Object.assign(element("div", "outline"), { role: "navigation" }); // a nav would be taken for a sidebar
  const list = element("div", "outline-list");
  titles.ariaLabel = "On this page";
  titles.append(element("h2", "", "On this page"), list);
  let isClosed = localStorage.getItem(CLOSED) !== null;
  titles.classList.toggle("closed", isClosed);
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

  const isBeside = () => getComputedStyle(titles).getPropertyValue("--beside") === "1";

  /** Says in the button of the titles what it does here. */
  function showButton() {
    const opener = titles.parentNode?.querySelector(".outline-button");
    if (!opener) return;
    opener.hidden = !outline.length;
    opener.ariaPressed = isBeside() ? String(!isClosed) : null;
    opener.ariaHasPopup = isBeside() ? null : "menu";
  }

  function toggleTitles() {
    isClosed = !isClosed;
    if (isClosed) localStorage.setItem(CLOSED, "");
    else localStorage.removeItem(CLOSED);
    titles.classList.toggle("closed", isClosed);
    showButton();
  }

  /** Marks the title that is read. */
  function mark() {
    showButton();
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
    const opener = named(button("outline", "button small-button outline-button", icon("list", { size: 16 })), "On this page");
    const acts = element("div", "page-acts stop", saves, element("div", "turns", withHint(opener, "On this page"), button("mode", "button small-button mode")));
    const late = element("div", "late", Object.assign(element("p", "problem"), { role: "alert" }));
    const body = element("section", "stop part body", element("div", "text"), element("div", "writer"), element("div", "about", Object.assign(button("run", "changed"), { key: "h" }), Object.assign(button("run", "changed verify", "Verify"), { key: "v" })), late);
    body.write = writing.start;
    acts.stop = body.stop = "text";
    const archived = element("p", "archived stop quiet", element("span", "", "This page is archived."), button("run", "button small-button", "Bring it back"));
    archived.stop = "restore";
    const bar = createPageBar(field);
    const header = Object.assign(element("header", "", element("h1"), acts, bar.node), { bar });
    new ResizeObserver(() => header.closest(".page")?.style.setProperty("--top", `${header.offsetHeight}px`)).observe(header); // what is written is never below it
    return element("div", "", header, archived, body);
  }

  function drawPage(node, { text: message, title, mode, body: { edited }, about, archived: gone }, pages) {
    const [top, archived, body] = node.children;
    archived.hidden = !gone;
    const [text, writer, foot, late] = body.children;
    const [says, verify] = foot.children;
    field.goesIn(writer);
    const { isOpen, isHalf, canVerify, problem, text: words } = writing.update(message, mode);
    const content = { ...message.content, text: words };
    const place = mode === "preview" ? () => {} : holdPlace(text, writer);
    body.classList.toggle("writable", isOpen);
    body.classList.toggle("writing", isHalf);
    writer.toggleAttribute("data-empty", !content.text);
    if (isNew(late, "problem", problem)) late.firstChild.textContent = problem;
    top.querySelector(".saves").classList.toggle("needed", isHalf);
    const turn = top.querySelector(".mode");
    turn.textContent = mode === "preview" ? "Edit" : "Done";
    turn.hidden = Boolean(gone); // an archived page is not saved
    top.firstChild.textContent = title;
    top.bar.node.classList.toggle("away", mode === "preview");
    if (mode !== "preview") top.bar.update();
    body.message = message;
    if (!isOpen && isNew(body, "text", [content.text, content.images, pages.map(({ link }) => link), shownIn(app, content.text)])) {
      text.replaceChildren(...messageNodes(app, content, previews));
      for (const link of linkAndEmbed(app, text, previews, { inPage: true })) Object.assign(link, { stop: `link ${link.to}` }).classList.add("stop");
      [...text.children].filter(({ tagName }) => /^H\d$/.test(tagName)).forEach((heading, i) => { Object.assign(heading, { stop: `heading ${i}` }).classList.add("stop"); });
    }
    foot.hidden = !message.content.text;
    says.textContent = about;
    says.disabled = !edited;
    verify.hidden = !canVerify;
    place();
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
        if (isBeside()) toggleTitles();
        else openTitles(pressed);
        return true;
      }
      if (["mode", "save", "cancel"].includes(pressed.act)) {
        const done = pressed.act === "mode" && center.shown().page.mode !== "preview";
        if (done) {
          center.show("preview");
          on.redraw();
        } else if (pressed.act === "mode") writing.start();
        else writing[pressed.act](center.shown().page.text);
        if (pressed.act === "cancel" || done) on.close();
        return true;
      }
      return false;
    },
  };
}
