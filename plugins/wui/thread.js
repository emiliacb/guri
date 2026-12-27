/** The conversation: its messages and the work of who answers. */
import { answersOf, blocksOf, dayName, isAgent, machineLines, pagesOf, pagesPath, threadOf, when, withChats, writtenBy } from "/ui.js";
import { avatar } from "./avatar.js";
import { createEdits, editsNode, updateEdits } from "./edits.js";
import { button, element } from "./element.js";
import { linkAndEmbed, shownIn } from "./embeds.js";
import { drawQuoted } from "./quoting.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";
import { messageNodes } from "./markdown.js";
import { openMenu } from "./menu.js";
import { drawTogether } from "./chats.js";
import { createDrawn } from "./drawn.js";
import { createPagePreviews } from "./previews.js";
import { createTurns } from "./turns.js";
import { workNode } from "./work.js";

const AT_END = 1; // pixels

const timeOf = (at) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

const ACTS = { Edit: "edit", Copy: "copy", Quote: "reply", Thread: "message", Changes: "clock", Save: "plus" }; // the icon of what can be done with a message

/** The picture or the name of who wrote, which opens their profile. */
const faceNode = (name, ...children) => Object.assign(button("profile", "face", ...children), { who: name, ariaLabel: `Profile of ${name}` });

const actNode = (act, title, image, more = {}) => Object.assign(button(act, `icon-button ${act}`, icon(image, { size: 14 })), { ariaLabel: title, ...more });

function messageNode() {
  const acts = element("div", "message-acts", actNode("quote", "Quote", ACTS.Quote, { title: "Quote" }), actNode("thread", "Thread", ACTS.Thread, { title: "Thread" }), actNode("more", "What to do with it", "more", { ariaHasPopup: "menu" }), actNode("take", "Edit", "edit", { title: "Edit" }), actNode("remove", "Remove", "x", { title: "Remove" }));
  return element("article", "message", element("div", "side"), element("div", "body", element("div", "who"), button("find-quoted", "quoted"), element("div", "text"), button("thread", "answers"), acts, editsNode(), element("span", "unseen-text", "Waits")));
}

/** A subchannel, hanging from the message that opened it: who is there, how much was said and the last thing. */
function cardNode({ name, status, count, last }, { who = [], opened = 0, author, text } = {}, doing, app) {
  const said = count - opened; // what opened the ones inside is not a message of anybody
  const about = [element("strong", "", name.split("/").at(-1)), element("span", "stack", ...who.map((one) => avatar(app, one)))];
  if (said) about.push(element("small", "", `${said} message${said === 1 ? "" : "s"} · ${when(last)}`));
  if (status) about.push(element("small", "tag", status));
  const below = doing ? [element("span", "pulse"), `${doing} is working`] : [author ? `${author}: ${text}` : said ? "" : "Nobody wrote yet"];
  return button("card", "card", element("span", "elbow"), element("span", "inside", element("span", "line-one", ...about), element("span", "line-two", ...below)), icon("chevron-right", { size: 15 }));
}

/** @param {{ again: boolean, asks?: boolean, picked: boolean, peek?: any, doing?: string, together?: any, takes?: boolean, where?: string }} how `peek` is what createPeeks() knows of its subchannel, `doing` who works there, `together` the chats that it is the first one of, `takes` whether it waits and can be taken back, and `where` who it waits for */
function updateMessage(node, message, { again, asks, picked, peek, doing, together, takes, where }, app, previews) {
  const { person, author, at, color, thread, content: { system, child, text, images, sticker, quote } } = message;
  const [side, body] = node.children;
  const [who, quoted, words, answers, acts] = body.children;
  const alone = system && !person;

  node.message = message;
  node.className = "message";
  for (const [kind, is] of Object.entries({ person, again, system: alone, picked, waiting: message.waiting })) node.classList.toggle(kind, Boolean(is));
  const headed = !again || asks; // one that stays at the top says who wrote it, also after another one of the same person
  if (isNew(node, "who", [author, at, color, again, alone, headed])) {
    const timeNode = () => Object.assign(element("time", "", timeOf(at)), { dateTime: new Date(at).toISOString(), title: new Date(at).toLocaleString("en-GB") });
    const face = () => faceNode(author, avatar(app, author, "big"));
    side.replaceChildren(...(again ? [timeNode(), ...(headed ? [face()] : [])] : alone ? [] : [face()]));
    who.replaceChildren(...(headed ? [alone ? element("b", "", "guri") : faceNode(author, element("b", "", author)), timeNode(), ...(writtenBy(message) ? [element("small", "quiet", writtenBy(message))] : [])] : []));
    who.hidden = !headed;
  }
  acts.hidden = Boolean(child) || (message.waiting && !takes);
  body.querySelector(":scope > .unseen-text").hidden = !message.waiting; // the gray says it only to who sees
  drawQuoted(quoted, quote);
  answers.hidden = !thread;
  if (thread && isNew(node, "thread", thread.count)) answers.replaceChildren(icon("message", { size: 13 }), answersOf(thread));
  const isLinked = !child && text?.includes("[[") && pagesPath(app);
  const pages = isLinked ? pagesOf(app) : undefined;
  if (together) drawTogether(words, together, app);
  else if (isNew(node, "text", child ? [child.name, child.status, child.count, child.last, peek, doing] : [text, images, sticker, where, pages?.map(({ link }) => link), isLinked && shownIn(app, text)])) {
    words.replaceChildren(...(child ? [cardNode(child, peek, doing, app)] : messageNodes(app, { text: text?.trim() ? text : "(no reply)", images, sticker }, previews)), ...(where ? [element("small", "quiet", where)] : []));
    if (isLinked) linkAndEmbed(app, words, previews);
  }
}

/**
 * @param {object} options
 * @param {HTMLElement} options.scroll
 * @param {HTMLElement} options.thread
 * @param {HTMLElement} options.latest the button that goes to the end
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {any} options.work what followWork() gives
 * @param {(child: any) => any} options.peek what createPeeks() gives
 * @param {{ stop: () => void, say: (text: string) => void, redraw: () => void, close: () => void, write: () => void, takeBack: (id: number, edits: boolean) => void }} options.on `close` gives the keys back to the field, and `write` too, although it opens the keyboard of a phone
 */
export function createThread({ scroll, thread, latest, app, navigation, work, peek, on }) {
  const { state } = app;
  const empty = element("div", "empty");
  const messages = element("div", "messages");
  const machines = element("div", "machines");
  const line = workNode(on.stop);
  const clickEdits = createEdits({ app, navigation, redraw: on.redraw, close: on.close });
  const unfolded = new Set(); // the first message of the chats that are seen one by one
  let shown; // the channel on the screen
  let working;
  let found = navigation.center.found();

  const turns = createTurns(scroll, messages);
  const drawn = createDrawn(scroll, messages);
  let waits = false; // for a frame, to draw what came near

  thread.append(empty, messages, machines);

  /** What to do where there is nothing to read. */
  function drawEmpty(isEmpty) {
    const name = app.placeName(state.channel);
    const answers = isAgent(app, name.split("/")[0].slice(1));
    const progress = app.places().find(({ id }) => id === state.channel)?.progress;
    const beside = Boolean(navigation.center.beside());
    empty.hidden = !isEmpty;
    if (!isEmpty || !isNew(empty, "what", [state.channel, name, beside])) return;
    empty.replaceChildren(...(beside ? [element("h2", "", "Nothing was written yet")] : progress ? [
      avatar(app, progress.agent, "big"),
      element("h2", "", name.split("/").at(-1)),
      element("p", "", `Here you see how ${progress.agent} works on this goal.\nWhat you write below, it reads.`),
    ] : name.startsWith("@") ? [
      avatar(app, name, "big"),
      element("h2", "", name.slice(1)),
      answers ? element("div", "choices", ...["What can you do?", "What did you do today?"].map((text) => button("say", "button", text))) : element("p", "", "Only the two of you read this conversation."),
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

  function howOf({ message, again, asks, chats, text }) {
    const { child } = message.content;
    if (chats) {
      const picked = chats.find(({ id }) => id === navigation.picked())?.id;
      return { again, asks, picked: false, together: { chats, text, picked, open: picked !== undefined || unfolded.has(message.id) } };
    }
    const doing = child && app.work(child.id);
    const where = message.waiting && !app.work(state.channel) ? work.busyWith(message) : undefined;
    return { again, asks, picked: message.id === navigation.picked(), peek: child && peek(child), doing: doing?.bot, takes: message.author === state.person, where };
  }

  /** @param {any} [lost] the key to draw around, when the bar was taken to where nothing is drawn */
  function update(lost) {
    const doing = app.work(state.channel);
    const same = shown === state.channel;
    // With something below that is not here yet, its end is not the end of the conversation.
    const place = same && lost === undefined && (state.scroll > AT_END || app.hasNewer(state.channel)) ? anchor() : undefined;
    const chosen = navigation.center.chosen();
    const picked = chosen?.startsWith("message ") ? Number(chosen.slice(8)) : undefined;
    const isFound = found !== navigation.center.found();
    const { scrollTop } = scroll;

    working = doing;
    const queued = new Set(work.queued(state.channel).map(({ id }) => id));
    const list = app.messages(state.channel).map((message) => ({ ...message, waiting: queued.has(message.id) })); // one that is read at once is never seen as waiting
    const blocks = blocksOf(withChats(threadOf(list, Boolean(doing))), Boolean(doing));
    drawEmpty(!app.loading(state.channel) && !blocks.length);
    const keyOf = (id) => id === undefined ? undefined : blocks.find(({ message, chats }) => message?.id === id || chats?.some((one) => one.id === id))?.key;
    const target = keyOf(picked);
    // One that left the screen, and the keys went to another, moves nothing.
    const moved = target !== undefined && (isFound || (messages.picked !== picked && (messages.picked === undefined || keyOf(messages.picked) !== undefined)));
    messages.picked = picked;
    turns.draw(drawn.of(blocks, moved ? target : lost ?? place?.node.key, [target]), {
      make: ({ key, type, at }) => drawn.node(key, () => {
        if (type === "gap") return element("div", "gap");
        if (type === "message" || type === "chats") return messageNode();
        if (type === "reply") return element("article", "message reply", element("div", "side"), element("div", "body", element("div", "who"), line.node));
        return type === "day" ? element("div", "day", element("span", "", dayName(at))) : element("div", "day cleared", element("span", "", "Agents start fresh from here"));
      }),
      update(node, block) {
        const { type, message, chats, height } = block;
        if (type === "gap") node.style.height = `${height}px`;
        if (message) {
          node.chats = chats;
          updateMessage(node, message, howOf(block), app, previews);
          updateEdits(node.querySelector(".edits"), message, app);
        }
        if (type !== "reply" || !isNew(node, "who", [doing.bot, doing.color])) return;
        node.children[0].replaceChildren(faceNode(doing.bot, avatar(app, doing.bot, "big")));
        node.querySelector(".who").replaceChildren(faceNode(doing.bot, element("b", "", doing.bot)));
      },
    });
    tick();
    for (const node of nodes()) node.classList.toggle("chosen", `message ${node.message.id}` === chosen);
    const slid = place?.node.isConnected ? place.node.getBoundingClientRect().top - place.at : 0;
    if (place?.node.isConnected) { if (slid) scroll.scrollTop += slid; } // writing it stops a scroll that goes on its own on a phone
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
    const { id, author } = node.message;
    const does = navigation.center.stops().find((one) => one.id === `message ${id}`)?.does ?? [];
    const run = (key) => {
      navigation.center.run(`message ${id}`, key);
      on.redraw();
    };
    openMenu(author, [does.filter(({ name }) => name).map(({ name, key }) => ({ title: name, image: ACTS[name], run: () => key === "e" ? node.querySelector(".edit").click() : key === "q" || key === "t" ? answer(id, key) : run(key) }))], from, { from, close: () => {} });
  }

  /** Quotes a message, or answers it in a thread, which opens if it is there. The field gets the keys, also on a phone: what comes next is to write. */
  function answer(id, key) {
    navigation.center.run(`message ${id}`, key);
    on.redraw();
    if (navigation.quoting.now()) on.write();
  }

  function tick() {
    if (working) line.update(working, work.lasts(state.channel));
    const lines = working ? [] : machineLines(app.machines(state.channel)).map(({ text }) => text);
    if (isNew(machines, "lines", lines)) machines.replaceChildren(...lines.map((text) => element("p", "", text)));
  }

  /** The message that stays at the top, and the way to the end below. What comes near is drawn, and asked for if it is not here. */
  function follow() {
    latest.hidden = !(state.scroll > scroll.clientHeight / 2 || app.hasNewer(state.channel));
    turns.follow();
    if (!scroll.clientHeight) return;
    if (!navigation.center.beside() && drawn.isNearTop() && app.hasOlder(state.channel)) app.older(state.channel);
    if (!navigation.center.beside() && drawn.isNearEnd() && app.hasNewer(state.channel)) app.newer(state.channel);
    if (waits || !drawn.isShort()) return;
    waits = true;
    requestAnimationFrame(() => {
      waits = false;
      update(drawn.lost());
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
    update();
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
    else if (pressed.act === "find-quoted") navigation.find(pressed.closest(".message").message.content.quote);
    else if (pressed.act === "more") showActs(pressed, pressed.closest(".message"));
    else if (pressed.act === "card") navigation.open(pressed.closest(".message").message.content.child.id);
    else if (pressed.act === "chat") navigation.open(pressed.channel);
    else if (pressed.act === "together") {
      const { id } = pressed.closest(".message").message;
      if (!unfolded.delete(id)) unfolded.add(id);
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
    /** The subchannels that can be seen. */
    cards() {
      const { top, bottom } = scroll.getBoundingClientRect();
      return nodes().filter((node) => {
        const box = node.getBoundingClientRect();
        return node.message.content.child && box.top + 20 > top && box.top < bottom;
      }).flatMap(({ message, chats = [message] }) => chats).map(({ id, content }) => ({ id, channel: content.child.id }));
    },
    page: (direction) => scroll.scrollBy(0, direction * scroll.clientHeight / 2),
  };
}
