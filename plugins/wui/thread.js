/** The conversation: its messages and the work of who answers. */
import { answersOf, blocksOf, dayName, emptyText, isAgent, offerOf, pagesOf, pagesPath, shownName, shownPlace, threadOf, writtenBy } from "/ui.js";
import { avatar } from "./avatar.js";
import { createEdits, editsNode, updateEdits } from "./edits.js";
import { button, element, hide } from "./element.js";
import { linkAndEmbed, shownIn } from "./embeds.js";
import { drawQuoted } from "./quoting.js";
import { icon } from "./icon.js";
import { drawPart, isNew } from "./keep.js";
import { messageNodes } from "./markdown.js";
import { openMenu } from "./menu.js";
import { drawOpened } from "./chats.js";
import { createDrawn } from "./drawn.js";
import { createPagePreviews } from "./previews.js";
import { withHint } from "./tooltip.js";
import { createTurns } from "./turns.js";
import { workNode } from "./work.js";

const AT_END = 1; // pixels

const timeOf = (at) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** The picture or the name of who wrote, which opens their profile. */
const faceNode = (name, called, ...children) => Object.assign(button("profile", "face", ...children), { who: name, ariaLabel: `Profile of ${called}` });

const actNode = (act, title, image) => withHint(button(act, `icon-button ${act}`, icon(image, { size: 14 })), title);
const moreNode = () => Object.assign(button("more", "icon-button more", icon("more", { size: 14 })), { ariaLabel: "What to do with it", ariaHasPopup: "menu" });

function messageNode() {
  const acts = element("div", "message-acts", actNode("quote", "Quote", "reply"), actNode("thread", "Thread", "message"), moreNode(), actNode("take", "Edit", "edit"), actNode("remove", "Remove", "x"));
  return element("article", "message", element("div", "side"), element("div", "body", element("div", "who"), button("find-quoted", "quoted"), element("div", "text"), button("thread", "answers"), element("div", "offer"), acts, editsNode(), element("span", "unseen-text", "Waits")));
}

/** @param {{ again: boolean, asks?: boolean, opened?: any[], picked?: any, takes?: boolean, where?: string }} how `opened` is the line and the rows of the channels that it is the first one of, `picked` the one that the keys chose, `takes` whether it waits and can be taken back, and `where` who it waits for */
function updateMessage(node, message, { again: follows, asks, opened, picked, takes, where }, app, previews) {
  const { person, author, called, at, color, drawn: text, thread, content: { system, child, images, sticker, quote } } = message;
  const [side, body] = node.children;
  const [who, quoted, words, answers, offered, acts] = body.children;
  const alone = system && !person;
  const again = follows || alone; // a notice has no name and no face

  node.message = message;
  for (const [kind, is] of Object.entries({ person, again, system: alone, waiting: message.waiting, changing: node.querySelector(":scope > .body.writing") })) node.classList.toggle(kind, Boolean(is));
  const headed = !again || asks; // one that stays at the top says who wrote it, also after another one of the same person
  if (isNew(node, "who", [author, called, at, color, again, alone, headed])) {
    const timeNode = () => Object.assign(element("time", "", timeOf(at)), { dateTime: new Date(at).toISOString(), title: new Date(at).toLocaleString("en-GB") });
    const face = () => faceNode(author, called, avatar(app, author, "big"));
    side.replaceChildren(...(again ? [timeNode(), ...(headed ? [face()] : [])] : [face()]));
    who.replaceChildren(...(headed ? [faceNode(author, called, element("b", "", called)), timeNode(), ...(writtenBy(message) ? [element("small", "quiet", writtenBy(message))] : [])] : []));
    who.hidden = !headed;
  }
  hide(acts, Boolean(child || (message.waiting && !takes)));
  hide(body.querySelector(":scope > .unseen-text"), !message.waiting); // the gray says it only to who sees
  hide(acts.querySelector(".message-acts > :nth-child(2)"), !thread && !app.can("member"));
  drawQuoted(quoted, quote);
  hide(answers, !thread);
  if (thread && isNew(node, "thread", thread.count)) answers.replaceChildren(icon("message", { size: 13 }), answersOf(thread));
  const offer = offerOf(message);
  hide(offered, !offer);
  if (offer && isNew(node, "offer", offer)) {
    const act = (key, title) => Object.assign(button("offer", "offer-act", title), { key });
    offered.replaceChildren(...(offer.settings ? [act("o", offer.text)] : offer.file ? [element("span", "", offer.text), element("span", "offer-acts", act("o", offer.file))] : offer.channel ? [Object.assign(button("offer", "offer-go", icon("arrow-right", { size: 13 }), element("span", "", offer.text)), { key: "o" })] : [element("span", "", offer.text), ...(offer.acts ? [element("span", "offer-acts", act("a", offer.acts[0]), act("d", offer.acts[1]))] : [])]));
  }
  const isLinked = !child && text?.includes("[[") && pagesPath(app);
  const pages = isLinked ? pagesOf(app) : undefined;
  if (opened) drawOpened(words, opened, picked);
  else if (isNew(node, "text", [text, images, sticker, where, pages?.map(({ link }) => link), isLinked && shownIn(app, text)])) {
    words.replaceChildren(...messageNodes(app, { text: text?.trim() ? text : "(no reply)", images, sticker }, previews), ...(where ? [element("small", "quiet", where)] : []));
    if (isLinked) linkAndEmbed(app, words, previews);
  }
}

/** What is left of a message that cannot be drawn: who wrote it, and its text as it was written. */
function drawPlain(node, message) {
  node.message = message;
  node.drawn = {}; // the next time all of it is drawn again, or it would stay plain
  const who = node.querySelector(".who");
  if (!who.textContent) who.textContent = message.called;
  node.querySelector(".text").innerText = message.content.text; // with its line breaks
}

/**
 * @param {object} options
 * @param {HTMLElement} options.scroll
 * @param {HTMLElement} options.thread
 * @param {HTMLElement} options.latest the button that goes to the end
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {any} options.work what followWork() gives
 * @param {{ stop: () => void, say: (text: string) => void, redraw: () => void, close: () => void, write: () => void, takeBack: (id: number, edits: boolean) => void }} options.on `close` gives the keys back to the field, and `write` too, although it opens the keyboard of a phone
 */
export function createThread({ scroll, thread, latest, app, navigation, work, on }) {
  const { state } = app;
  const empty = element("div", "empty");
  const messages = element("div", "messages");
  const line = workNode(on.stop);
  const clickEdits = createEdits({ app, navigation, redraw: on.redraw, close: on.close });
  let shown; // the channel on the screen
  let working;
  let found = navigation.center.found();

  const turns = createTurns(scroll, messages);
  const drawn = createDrawn(scroll, messages);
  let waits = false; // for a frame, to draw what came near

  thread.append(empty, messages);

  /** What to do where there is nothing to read. */
  function drawEmpty(isEmpty) {
    const name = app.placeName(state.channel);
    const answers = isAgent(app, name.split("/")[0].slice(1));
    const progress = app.places().find(({ id }) => id === state.channel)?.progress;
    const beside = Boolean(navigation.center.beside());
    const said = progress ? emptyText(app, progress) : shownPlace(app, name);
    empty.hidden = !isEmpty;
    if (!isEmpty || !isNew(empty, "what", [state.channel, name, said, beside])) return;
    empty.replaceChildren(...(beside ? [element("h2", "", "Nothing was written yet")] : progress ? [
      avatar(app, progress.agent, "big"),
      element("h2", "", name.split("/").at(-1)),
      element("p", "", said),
    ] : name.startsWith("@") ? [
      avatar(app, name, "big"),
      element("h2", "", said),
      ...(answers ? [element("div", "choices", ...["What can you do?", "What did you do today?"].map((text) => button("say", "button", text)))] : []),
    ] : [
      element("h2", "", `This is the start of ${name}`),
      element("p", "", "Everybody in the channel reads what is\nwritten here. Name an agent and it answers."),
    ]));
  }

  const nodes = () => [...messages.querySelectorAll(".message")].filter(({ message }) => message);

  /** The first message that can be seen, and where. New things above it, like an answer that arrives late, do not move it. */
  function anchor() {
    const { top, bottom } = scroll.getBoundingClientRect();
    const node = nodes().find((one) => { // a stuck one stays where it is, whatever is above
      const box = one.getBoundingClientRect();
      return !one.classList.contains("stuck") && box.bottom > top && box.top < bottom;
    });
    return node && { node, at: node.getBoundingClientRect().top };
  }

  /** Something in the conversation gets another height. What is above the screen moves nothing in it, and who is at the end stays there. */
  function hold(node, change) {
    // Also what is in the message that stays is above all that is read, though it is seen at the top.
    const isAbove = node.getBoundingClientRect().bottom <= scroll.getBoundingClientRect().top || Boolean(node.closest(".message.stuck"));
    const { scrollTop } = scroll;
    change();
    if (!node.isConnected || !scroll.clientHeight) return;
    if (state.scroll > AT_END && !isAbove) {
      scroll.scrollTop = scrollTop;
      state.scroll = Math.max(0, scroll.scrollHeight - scroll.clientHeight - scrollTop);
    } else scroll.scrollTop = scroll.scrollHeight - scroll.clientHeight - (state.scroll ?? 0);
  }
  const previews = createPagePreviews(app).inMessages(scroll, hold);

  function howOf({ message, again, asks, line: opens, rows }) {
    if (opens) return { again, asks, opened: [opens, ...rows], picked: navigation.picked() };
    const where = message.waiting && !app.work(state.channel) ? work.busyWith(message) : undefined;
    return { again, asks, takes: message.author === state.person, where };
  }

  /** @param {any} [lost] the key to draw around, when the bar was taken to where nothing is drawn */
  function update(lost, toEnd) {
    const doing = app.work(state.channel);
    const same = shown === state.channel;
    if (!same) drawn.leave();
    // With something below that is not here yet, its end is not the end of the conversation.
    const place = same && !toEnd && lost === undefined && (state.scroll > AT_END || app.hasNewer(state.channel)) ? anchor() : undefined;
    const chosen = navigation.center.chosen();
    const picked = chosen?.startsWith("message ") ? Number(chosen.slice(8)) : undefined;
    const isFound = found !== navigation.center.found();
    const { scrollTop } = scroll;

    working = doing;
    const queued = new Set(work.queued(state.channel).map(({ id }) => id));
    const list = app.messages(state.channel).map((message) => ({ ...message, waiting: queued.has(message.id) })); // one that is read at once is never seen as waiting
    const isBusy = Boolean(doing) && !app.hasNewer(state.channel); // the answer is written at the end
    const blocks = blocksOf(navigation.opened(threadOf(list, isBusy)), isBusy);
    drawEmpty(!app.loading(state.channel) && !blocks.length);
    const keyOf = (id) => id === undefined ? undefined : blocks.find(({ message }) => message?.id === id)?.key;
    const target = keyOf(picked);
    // One that left the screen, and the keys went to another, moves nothing.
    const moved = target !== undefined && (isFound || (messages.picked !== picked && (messages.picked === undefined || keyOf(messages.picked) !== undefined)));
    messages.picked = picked;
    turns.draw(drawn.of(blocks, moved ? target : lost ?? place?.node.key, [target]), {
      make: ({ key, type, at }) => drawn.node(key, () => {
        if (type === "gap") return element("div", "gap");
        if (type === "message" || type === "opened") return messageNode();
        if (type === "reply") return element("article", "message reply", element("div", "side"), element("div", "body", element("div", "who"), line.node));
        return type === "day" ? element("div", "day", element("span", "", dayName(at))) : element("div", "day cleared", element("span", "", "Agents start fresh from here"));
      }),
      update(node, block) {
        const { type, message, height } = block;
        if (type === "gap") node.style.height = `${height}px`;
        if (message) {
          drawPart(app, "a message", () => {
            updateEdits(node.querySelector(".edits"), message, app);
            updateMessage(node, message, howOf(block), app, previews);
          }, () => drawPlain(node, message));
        }
        const called = type === "reply" && shownName(app, doing.bot);
        if (!called || !isNew(node, "who", [doing.bot, called, doing.color])) return;
        node.children[0].replaceChildren(faceNode(doing.bot, called, avatar(app, doing.bot, "big")));
        node.querySelector(".who").replaceChildren(faceNode(doing.bot, called, element("b", "", called)));
      },
    });
    tick();
    for (const node of nodes()) node.classList.toggle("chosen", `message ${node.message.id}` === chosen);
    const slid = place?.node.isConnected ? place.node.getBoundingClientRect().top - place.at : 0;
    if (place?.node.isConnected) {
      if (slid) scroll.scrollTop += slid; // writing it stops a scroll that goes on its own on a phone
      if (scroll.clientHeight) state.scroll = Math.max(0, scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop); // more can have come below
    }
    else if (lost !== undefined) scroll.scrollTop = scrollTop;
    else scroll.scrollTop = scroll.scrollHeight - scroll.clientHeight - (state.scroll ?? 0);
    drawn.measure();
    shown = state.channel;
    if (isFound) showFound(messages.querySelector(".chosen"));
    else if (isNew(messages, "chosen", chosen)) turns.reveal(messages.querySelector(".chosen"), "nearest");
    follow();
  }

  function showFound(node) {
    found = navigation.center.found();
    turns.reveal(node, "center");
    state.scroll = Math.max(0, scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop); // when it comes from home the thread gets its height after this, and goes where this says
    node?.querySelector(".body").animate([{ background: "var(--selected)" }, { background: "var(--selected)", offset: 0.4 }, { background: "transparent" }], 1_400);
  }

  /** The same that the keys do with a message, but it is changed in its place. */
  function showActs(from, node) {
    const { id, called } = node.message;
    const does = navigation.center.stops().find((one) => one.id === `message ${id}`)?.does ?? [];
    const run = (key) => {
      navigation.center.run(`message ${id}`, key);
      on.redraw();
    };
    openMenu(called, [does.filter(({ name }) => name).map(({ name, image, key }) => ({ title: name, image, run: () => key === "e" ? node.querySelector(".edit").click() : key === "q" || key === "t" ? answer(id, key) : run(key) }))], from, { from, close: () => {} });
  }

  /** Quotes a message, or answers it in a thread, which opens if it is there. The field gets the keys, also on a phone: what comes next is to write. */
  function answer(id, key) {
    navigation.center.run(`message ${id}`, key);
    on.redraw();
    if (navigation.quoting.now()) on.write();
  }

  function tick() {
    if (working) line.update(working, app.now());
  }

  /** The message that stays at the top, and the way to the end below. What comes near is drawn, and asked for if it is not here. */
  function follow() {
    hide(latest, !(state.scroll > scroll.clientHeight / 2 || app.hasNewer(state.channel)));
    turns.follow();
    if (!scroll.clientHeight) return;
    if (!navigation.center.beside() && drawn.isNearTop() && app.hasOlder(state.channel)) app.older(state.channel);
    if (!navigation.center.beside() && drawn.isNearEnd() && app.hasNewer(state.channel)) app.newer(state.channel);
    if (waits || !drawn.isShort()) return;
    waits = true;
    requestAnimationFrame(() => {
      waits = false;
      // Taken to the end, it is the end also when what is there is higher than it was thought.
      update(state.scroll > AT_END || app.hasNewer(state.channel) ? drawn.lost() : undefined);
      state.scroll = Math.max(0, scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop);
    });
  }

  let height = scroll.clientHeight;
  let width = scroll.clientWidth;

  scroll.addEventListener("scroll", () => {
    if (scroll.clientHeight !== height) return; // it was the field that grew, and not the person
    state.scroll = Math.max(0, scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop);
    follow();
  });
  new ResizeObserver(() => {
    height = scroll.clientHeight;
    if (width !== scroll.clientWidth) drawn.forget(); // everything has another height
    width = scroll.clientWidth;
    turns.resized();
    scroll.scrollTop = scroll.scrollHeight - height - (state.scroll ?? 0);
  }).observe(scroll);
  latest.addEventListener("click", async () => {
    await app.latest(state.channel);
    state.scroll = 0;
    update(undefined, true); // without a gateway it is the end of what there is
  });
  thread.addEventListener("focusin", ({ target }) => {
    const stuck = target.matches(":focus-visible") && target.closest(".message.stuck");
    if (stuck) turns.reveal(stuck, "nearest"); // what has the keys can be in the part of it that is not seen
  });
  thread.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    const stuck = !pressed && !target.closest("a") && target.closest(".message.stuck");
    if (stuck && getSelection().isCollapsed) turns.reveal(stuck, "center");
    if (!pressed || clickEdits(pressed, pressed.closest(".message")?.message)) return;
    if (pressed.act === "profile") {
      navigation.center.openProfile(pressed.who);
      on.redraw();
    } else if (pressed.act === "take" || pressed.act === "remove") on.takeBack(pressed.closest(".message").message.id, pressed.act === "take");
    else if (pressed.act === "quote" || pressed.act === "thread") answer(pressed.closest(".message").message.id, pressed.act[0]);
    else if (pressed.act === "offer") {
      navigation.center.run(`message ${pressed.closest(".message").message.id}`, pressed.key);
      on.redraw();
    } else if (pressed.act === "find-quoted") navigation.find(pressed.closest(".message").message.content.quote);
    else if (pressed.act === "more") showActs(pressed, pressed.closest(".message"));
    else if (pressed.act === "opened" || pressed.act === "turn") {
      const { one } = pressed.closest(".opened");
      if (pressed.act === "turn") navigation.turnOpened(one.id);
      else navigation.pressOpened(one);
      on.redraw();
    } else if (pressed.act === "run" && pressed.to !== undefined) {
      navigation.center.follow(pressed.to);
      on.redraw();
    } else if (pressed.act === "say") on.say(pressed.textContent);
  });
  document.addEventListener("selectionchange", () => { if (drawn.isSplit()) update(); });
  setInterval(tick, 250);

  return {
    update,
    /** The messages on the screen, as selectedText() wants them. */
    messages: () => nodes().map((node) => ({ message: node.message, node })),
    /** The lines and the rows of the channels that were opened that can be seen. */
    cards() {
      const { top, bottom } = scroll.getBoundingClientRect();
      return [...messages.querySelectorAll(".opened")].filter((node) => {
        const box = node.getBoundingClientRect();
        return box.top + 20 > top && box.top < bottom;
      }).map(({ one }) => one);
    },
    page: (direction) => scroll.scrollBy(0, direction * scroll.clientHeight / 2),
  };
}
