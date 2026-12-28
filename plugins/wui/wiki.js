/** A page of the wiki: its text, which anybody can change in its place. What a click does is in createCenter(). */
import { PIXELS, besideText, blockOf, createWriting, missingIn, pagesOf, parsePage, shownName } from "/ui.js";
import { drawChats } from "./chats.js";
import { createRetitle, renameOf, renamesHere } from "/ui.js";
import { button, element, named } from "./element.js";
import { createPageBar } from "./format.js";
import { icon } from "./icon.js";
import { isNew, keep } from "./keep.js";
import { glide } from "./motion.js";
import { linkAndEmbed, shownIn } from "./embeds.js";
import { withHint } from "./tooltip.js";
import { markMissing, messageNodes } from "./markdown.js";
import { openMenu } from "./menu.js";
import { createPagePreviews } from "./previews.js";
import { createWriter } from "./writer.js";

const CLOSED = "guri.titles-closed";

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
  const from = page.getBoundingClientRect().top + page.clientHeight / 4; // the bar will cover what is above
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

/** A list of pages: each one with what is said of it. */
export const listNode = ({ title, rows }, list) => element("section", "", element("h2", "", title), ...rows.map((row, i) =>
  Object.assign(button("run", "stop linked", element("b", "", row.title), row.text ? element("span", "", row.text) : ""), { stop: `row ${list} ${i}`, title: row.title })));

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

  /** The titles of the page: a column at its side, which folds to its button and gives its room back to the text, or a menu of that button when there is no room. */
  const titles = Object.assign(element("div", "outline"), { role: "navigation" }); // a nav would be taken for a sidebar
  const list = element("div", "outline-list");
  titles.ariaLabel = "On this page";
  titles.append(list);
  let isClosed = localStorage.getItem(CLOSED) !== null;
  let outline = [];
  let read = 0;
  let sheet; // the page that is drawn
  /** The buttons of the page and the list of its titles, in the corner of its place, where nothing moves them. */
  const opener = named(button("outline", "icon-button outline-button", icon("list", { size: 17 })), "On this page");
  const title = Object.assign(button("outline", "outline-name", "On this page"), { tabIndex: -1, ariaHidden: "true" }); // the button says the same
  const turn = button("mode", "mode");
  const turnHint = withHint(turn, "Edit");
  const cancel = button("cancel", "button small-button", "Cancel");
  const unsaved = element("span", "unsaved", "Not saved");
  const corner = element("div", "corner", element("div", "turns", unsaved, cancel, element("div", "titled", title, turnHint, withHint(opener, "On this page"))), titles);

  const titleNode = ({ title }, i) => Object.assign(element("div", "stop", button("run", "outline-title", title)), { stop: `heading ${i}` });

  /** The titles of the text, as it is seen: in the field or read. */
  function headings() {
    const isWritten = field.isReady() && center.shown()?.page?.mode !== "preview";
    return isWritten ? field.headings() : [...sheet?.querySelectorAll(".text > .stop") ?? []];
  }

  let isBeside = false; // whether there is room for them

  /** Says in the button of the titles what it does here, and gives the column its room. */
  function showButton() {
    const page = sheet?.closest(".page");
    if (!page) return;
    isBeside = besideText(PIXELS, {}, page.clientWidth).titles.fits;
    const isListed = isBeside && !isClosed && outline.length > 0;
    corner.classList.toggle("listed", isListed);
    page.toggleAttribute("data-listed", isListed);
    opener.hidden = !outline.length;
    opener.ariaPressed = isBeside ? String(!isClosed) : null;
    opener.ariaHasPopup = isBeside ? null : "menu";
  }

  function toggleTitles() {
    isClosed = !isClosed;
    if (isClosed) localStorage.setItem(CLOSED, "");
    else localStorage.removeItem(CLOSED);
    const text = new Map([[sheet, sheet]]);
    const go = glide(text, 200);
    showButton();
    go(text);
    if (isClosed || corner.closest('[data-by="keys"]') || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const one of [titles, title]) one.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: getComputedStyle(sheet).getPropertyValue("--ease-out") });
  }
  /** Marks the title that is read. */
  function mark() {
    showButton();
    const page = sheet?.closest(".page");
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
    const items = outline.map(({ title }, i) => ({ title, checked: i === read, run() { center.run(`heading ${i}`); on.reveal(`heading ${i}`); on.redraw(); } }));
    openMenu("On this page", [items], from, { from, close: on.close });
  }

  function pageNode() {
    const late = element("div", "late", Object.assign(element("p", "problem"), { role: "alert" }));
    const body = element("section", "stop part body", element("div", "text"), element("div", "writer"), late);
    body.write = writing.start;
    body.stop = "text";
    const archived = element("p", "archived stop quiet", element("span", "", "This page is archived."), button("run", "button small-button", "Bring it back"));
    archived.stop = "restore";
    const bar = createPageBar(field);
    const heading = element("h1");
    const header = Object.assign(element("header", "", bar.node, heading), { bar, heading });
    retitles(heading);
    new ResizeObserver(() => header.closest(".page")?.style.setProperty("--top", `${bar.node.offsetHeight}px`)).observe(bar.node); // what is written is never below it
    return element("div", "", header, archived, body);
  }

  /** The title is changed in its place while the page is written, and also after two clicks: Enter or leaving it saves, and Escape leaves it as it was. */
  function retitles(heading) {
    let was;
    let channel;
    const retitle = createRetitle();
    heading.addEventListener("click", () => { // a dblclick does not come from a finger in every phone
      if (heading.isContentEditable || center.shown().page.archived) return;
      if (!retitle(app.state.channel, center.shown().page.mode !== "preview")) return on.redraw();
      heading.setAttribute("contenteditable", "plaintext-only");
      heading.focus();
      getSelection().selectAllChildren(heading);
    });
    heading.addEventListener("focus", () => { [was, channel] = [heading.textContent, app.state.channel]; });
    heading.addEventListener("keydown", (event) => {
      event.stopPropagation(); // they are not shortcuts
      if (event.key !== "Enter" && event.key !== "Escape") return;
      event.preventDefault();
      if (event.key === "Escape") heading.textContent = was;
      heading.blur();
    });
    heading.addEventListener("blur", async () => {
      const name = heading.textContent.trim();
      if (name !== was && (!name || !await renameOf(app, channel, navigation.edit).save(name))) heading.textContent = was;
      on.redraw();
    });
  }

  function drawPage(node, { text: message, title, mode, body: { edited }, about, archived: gone }, pages, foot) {
    const [top, archived, body] = node.children;
    archived.hidden = !gone;
    const [text, writer, late] = body.children;
    const [says, verify] = foot.children;
    field.goesIn(writer);
    const { isOpen, isHalf, isSaving, canVerify, problem, text: words } = writing.update(message, mode);
    const content = { ...message.content, text: words };
    const place = mode === "preview" ? () => {} : holdPlace(text, writer);
    body.classList.toggle("writable", isOpen);
    body.classList.toggle("writing", isHalf && mode !== "preview"); // else what is not saved would not be read
    writer.toggleAttribute("data-empty", !content.text);
    if (isNew(late, "problem", problem)) late.firstChild.textContent = problem;
    cancel.hidden = !isHalf || isSaving || Boolean(gone);
    unsaved.hidden = !isHalf || isOpen; // what is read looks like what is saved
    const name = mode === "preview" && !isHalf ? "Edit" : "Done"; // only Edit is understood as an icon alone
    if (turn.ariaLabel !== name || !turn.firstChild) {
      turn.ariaLabel = name;
      turn.className = name === "Edit" ? "icon-button mode" : "button small-button mode";
      turn.replaceChildren(name === "Edit" ? icon("edit", { size: 17 }) : name);
      turnHint.payload = { text: name };
    }
    turn.hidden = Boolean(gone); // an archived page is not saved
    const renames = mode !== "preview" && !gone && renamesHere(app.placeName(app.state.channel), app.views());
    if (document.activeElement !== top.heading) {
      if (renames) top.heading.setAttribute("contenteditable", "plaintext-only");
      else top.heading.removeAttribute("contenteditable");
      top.heading.textContent = title;
    }
    top.bar.node.classList.toggle("away", mode === "preview");
    if (mode !== "preview") top.bar.update();
    body.message = message;
    if (!isOpen && isNew(body, "text", [content.text, content.images, pages.map(({ link }) => link), shownIn(app, content.text)])) {
      text.replaceChildren(...messageNodes(app, content, previews, parsePage));
      for (const link of linkAndEmbed(app, text, previews, { inPage: true })) Object.assign(link, { stop: `link ${link.to}` }).classList.add("stop");
      [...text.children].filter(({ tagName }) => /^H\d$/.test(tagName)).forEach((heading, i) => { Object.assign(heading, { stop: `heading ${i}` }).classList.add("stop"); });
    }
    for (const link of text.querySelectorAll(".page-link")) markMissing(link, pagesOf(app));
    if (isOpen) field.misses(missingIn(pagesOf(app), words));
    foot.hidden = !message.content.text;
    says.textContent = about;
    says.disabled = !edited;
    verify.hidden = !canVerify || isHalf;
    place();
  }

  return {
    corner,
    headings,
    mark,
    /** The line of a block in the field, if that is what is seen. */
    lineOf(id) {
      const { page } = center.shown();
      return field.isReady() && page?.mode !== "preview" ? field.line((blockOf(field.text(), id) ?? blockOf(page.body.text, id))?.at) : undefined;
    },
    /** @param {any} view what createCenter() has in shown(). The `note` goes after the text */
    draw(node, view, note) {
      if (!node.wiki) {
        node.wiki = element("div", "wiki", element("article", "", element("div"), element("div", "goal-lines"), element("p", "quiet"), element("div", "lists"),
          Object.assign(element("div", "about", Object.assign(button("run", "changed"), { key: "h" }), Object.assign(button("run", "changed verify", "Verify"), { key: "v" })), { stop: "text" })));
        node.replaceChildren(node.wiki);
        new ResizeObserver(mark).observe(node.wiki.firstChild);
      }
      sheet = node.wiki;
      const [article] = node.wiki.children;
      if (note.parentNode !== article) article.firstChild.after(note);
      const [open, , chats, doing, lists, about] = article.children;
      const { page, pages } = view;
      const work = app.work(app.state.channel);
      if (isNew(lists, "rows", page?.lists)) lists.replaceChildren(...(page?.lists ?? []).map(listNode));
      keep(open, page ? [page] : [], { key: ({ channel }) => channel, make: pageNode, update: (one) => drawPage(one, page, pages, about) });
      if (!page) about.hidden = true;
      outline = page?.outline ?? [];
      titles.hidden = !outline.length;
      if (isNew(titles, "rows", outline)) list.replaceChildren(...outline.map(titleNode));
      drawChats(chats, page?.chats ?? [], app);
      showButton();
      requestAnimationFrame(mark);
      doing.hidden = !work;
      const called = work && shownName(app, work.bot);
      if (work && isNew(doing, "work", called)) doing.replaceChildren(element("span", "pulse"), `${called} is working on this page`);
    },
    /** @returns {boolean} whether the button was of a page */
    click(pressed) {
      if (pressed.act === "outline") {
        if (isBeside) toggleTitles();
        else openTitles(pressed);
        return true;
      }
      if (pressed.act === "mode" || pressed.act === "cancel") {
        const { mode, text: message } = center.shown().page;
        const { channel } = app.state;
        const done = pressed.act === "mode" && (mode !== "preview" || Boolean(app.state.half?.[message.id]));
        const read = () => {
          center.show("preview");
          on.redraw();
          on.close();
        };
        if (done) writing.save(message).then((isSaved) => { if (isSaved && app.state.channel === channel) read(); });
        else if (pressed.act === "mode") writing.start();
        else {
          writing.cancel(message);
          read();
        }
        return true;
      }
      return false;
    },
  };
}
