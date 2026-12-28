/** A page of the wiki: its text, which anybody can change in its place. What a click does is in createCenter(). */
import { blockOf, createWriting, pagesOf, parsePage } from "/ui.js";
import { drawChats } from "./chats.js";
import { plain, wrapped } from "./dialog.js";
import { KEEPS_NAME, createTwice, renameOf, renamesHere } from "/ui.js";
import { button, element, named } from "./element.js";
import { createPageBar } from "./format.js";
import { icon } from "./icon.js";
import { isNew, keep } from "./keep.js";
import { linkAndEmbed, shownIn } from "./embeds.js";
import { phone } from "./phone.js";
import { withHint } from "./tooltip.js";
import { markMissing, messageNodes } from "./markdown.js";
import { openMenu } from "./menu.js";
import { createPagePreviews } from "./previews.js";
import { createWriter } from "./writer.js";

const CLOSED = "guri.titles-closed";
const BESIDE = 960; // the narrowest page with its titles beside the text, which stays in the middle
const PHONE = matchMedia("(max-width: 759.98px)"); // the narrowest page with the titles at its side // there while the person has the titles closed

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
  let sheet; // the page that is drawn
  /** The buttons of the page and the list of its titles, in the corner of its place, where nothing moves them. */
  const opener = named(button("outline", "button small-button outline-button", icon("list", { size: 16 })), "On this page");
  const turn = button("mode", "button small-button mode");
  const turnHint = withHint(turn, "Edit");
  const corner = element("div", "corner", element("div", "turns", turnHint, withHint(opener, "On this page")), titles);

  const titleNode = ({ title, depth }, i) => {
    const node = Object.assign(element("div", "stop", button("run", "outline-title", title)), { stop: `heading ${i}` });
    node.style.setProperty("--depth", depth);
    return node;
  };

  /** The titles of the text, as it is seen: in the field or read. */
  function headings() {
    const isWritten = field.isReady() && center.shown()?.page?.mode !== "preview";
    return isWritten ? field.headings() : [...sheet?.querySelectorAll(".text > .stop") ?? []];
  }

  const isBeside = () => corner.classList.contains("beside");

  /** Says in the button of the titles what it does here, and gives the list its room. */
  function showButton() {
    const page = sheet?.closest(".page");
    if (!page) return;
    const beside = page.clientWidth >= BESIDE;
    corner.classList.toggle("beside", beside);
    page.toggleAttribute("data-outlined", beside && outline.length > 0);
    page.toggleAttribute("data-listed", beside && !isClosed && outline.length > 0);
    opener.hidden = !outline.length;
    opener.ariaPressed = beside ? String(!isClosed) : null;
    opener.ariaHasPopup = beside ? null : "menu";
  }

  function toggleTitles() {
    isClosed = !isClosed;
    if (isClosed) localStorage.setItem(CLOSED, "");
    else localStorage.removeItem(CLOSED);
    titles.classList.toggle("closed", isClosed);
    showButton();
    if (isClosed || corner.closest('[data-by="keys"]') || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    titles.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: getComputedStyle(sheet).getPropertyValue("--ease-out") });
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
    const indent = String.fromCharCode(8195); // a space that a menu does not take away
    const items = outline.map(({ title, depth }, i) => ({ title: indent.repeat(depth) + title, checked: i === read, run() { center.run(`heading ${i}`); on.reveal(`heading ${i}`); on.redraw(); } }));
    openMenu("On this page", [items], from, { from, close: on.close });
  }

  const listNode = ({ title, rows }, list) => element("section", "", element("h2", "", title), ...rows.map((row, i) =>
    Object.assign(button("run", "stop linked", element("b", "", row.title), row.text ? element("span", "", row.text) : ""), { stop: `row ${list} ${i}`, title: row.title })));

  function pageNode() {
    const saves = element("div", "saves page-acts", Object.assign(plain("button small-button", "Cancel"), { act: "cancel" }), wrapped("ui-button", Object.assign(plain("button small-button primary", "Save"), { act: "save" })));
    const late = element("div", "late", Object.assign(element("p", "problem"), { role: "alert" }));
    const body = element("section", "stop part body", element("div", "text"), element("div", "writer"), element("div", "about", Object.assign(button("run", "changed"), { key: "h" }), Object.assign(button("run", "changed verify", "Verify"), { key: "v" })), late);
    body.write = writing.start;
    saves.stop = body.stop = "text";
    const archived = element("p", "archived stop quiet", element("span", "", "This page is archived."), button("run", "button small-button", "Bring it back"));
    archived.stop = "restore";
    const bar = createPageBar(field);
    const heading = element("h1");
    const header = Object.assign(element("header", "", bar.node, heading, saves), { bar, heading, saves });
    retitles(heading);
    new ResizeObserver(() => header.closest(".page")?.style.setProperty("--top", `${header.offsetHeight}px`)).observe(header); // what is written is never below it
    return element("div", "", header, archived, body);
  }

  /** The title is changed in its place while the page is written, and on a phone also after two taps: Enter or leaving it saves, and Escape leaves it as it was. */
  function retitles(heading) {
    let was;
    let channel;
    const twice = createTwice();
    heading.addEventListener("click", () => { // a dblclick does not come from a finger in every phone
      if (!phone.matches || heading.isContentEditable || center.shown().page.archived || !twice(app.state.channel)) return;
      if (!renamesHere(app.placeName(app.state.channel), app.views())) {
        app.state.notice = KEEPS_NAME;
        return on.redraw();
      }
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
    // On a phone they are in the free part of the line of the buttons, and take no room under the title.
    for (const other of corner.querySelectorAll(":scope > .saves")) if (other !== top.saves) other.remove();
    const slot = PHONE.matches ? corner : top;
    if (top.saves.parentNode !== slot) slot.append(top.saves);
    top.saves.classList.toggle("needed", isHalf);
    const name = mode === "preview" ? "Edit" : "Done"; // only Edit is understood as an icon alone
    if (turn.ariaLabel !== name || !turn.firstChild) {
      turn.ariaLabel = name;
      turn.replaceChildren(mode === "preview" ? icon("edit", { size: 16 }) : name);
      turnHint.payload = { text: name };
    }
    turn.hidden = Boolean(gone); // an archived page is not saved
    const renames = (mode !== "preview" || document.activeElement === top.heading) && !gone && renamesHere(app.placeName(app.state.channel), app.views());
    if (renames) top.heading.setAttribute("contenteditable", "plaintext-only");
    else top.heading.removeAttribute("contenteditable");
    if (document.activeElement !== top.heading) top.heading.textContent = title;
    top.bar.node.classList.toggle("away", mode === "preview");
    if (mode !== "preview") top.bar.update();
    body.message = message;
    if (!isOpen && isNew(body, "text", [content.text, content.images, pages.map(({ link }) => link), shownIn(app, content.text)])) {
      text.replaceChildren(...messageNodes(app, content, previews, parsePage));
      for (const link of linkAndEmbed(app, text, previews, { inPage: true })) Object.assign(link, { stop: `link ${link.to}` }).classList.add("stop");
      [...text.children].filter(({ tagName }) => /^H\d$/.test(tagName)).forEach((heading, i) => { Object.assign(heading, { stop: `heading ${i}` }).classList.add("stop"); });
    }
    for (const link of text.querySelectorAll(".page-link")) markMissing(link, pagesOf(app));
    foot.hidden = !message.content.text;
    says.textContent = about;
    says.disabled = !edited;
    verify.hidden = !canVerify;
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
        node.wiki = element("div", "wiki", element("article", "", element("div"), element("div", "goal-lines"), element("p", "quiet"), element("div", "lists")));
        node.replaceChildren(node.wiki);
        new ResizeObserver(mark).observe(node.wiki.firstChild);
      }
      sheet = node.wiki;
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
      showButton();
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
