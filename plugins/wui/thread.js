/** The conversation: its messages, the work of who answers, and the last question while its answer is read. */
import { answersOf, blocksOf, dayName, isAgent, machineLines, threadOf, when, withTasks, writtenBy } from "/ui.js";
import { avatar } from "./avatar.js";
import { createEdits, editsNode, updateEdits } from "./edits.js";
import { button, element } from "./element.js";
import { drawQuoted } from "./quoting.js";
import { icon } from "./icon.js";
import { isNew, keep } from "./keep.js";
import { messageNodes } from "./markdown.js";
import { openMenu } from "./menu.js";
import { drawTogether } from "./tasks.js";
import { workNode } from "./work.js";

const AT_END = 1; // pixels

const timeOf = (at) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

const ACTS = { Edit: "edit", Copy: "copy", Quote: "reply", Thread: "message", Changes: "clock" }; // the icon of what can be done with a message

const actNode = (act, title, image, more = {}) => Object.assign(button(act, `icon-button ${act}`, icon(image, { size: 14 })), { ariaLabel: title, title, ...more });

function messageNode() {
  const acts = element("div", "message-acts", actNode("quote", "Quote", ACTS.Quote), actNode("thread", "Thread", ACTS.Thread), actNode("more", "What to do with it", "more", { ariaHasPopup: "menu" }));
  return element("article", "message", element("div", "side"), element("div", "body", element("div", "who"), button("find-quoted", "quoted"), element("div", "text"), button("thread", "answers"), acts, editsNode()));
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

/** @param {{ again: boolean, picked: boolean, peek?: any, doing?: string, together?: any }} how `peek` is what createPeeks() knows of its subchannel, `doing` who works there, and `together` the tasks that it is the first one of */
function updateMessage(node, message, { again, picked, peek, doing, together }, app) {
  const { person, author, at, color, thread, content: { system, child, text, images, quote } } = message;
  const [side, body] = node.children;
  const [who, quoted, words, answers, acts] = body.children;
  const alone = system && !person;

  node.message = message;
  node.className = "message";
  for (const [kind, is] of Object.entries({ person, again, system: alone, picked })) node.classList.toggle(kind, Boolean(is));
  if (isNew(node, "who", [author, at, color, again, alone])) {
    const time = Object.assign(element("time", "", timeOf(at)), { dateTime: new Date(at).toISOString(), title: new Date(at).toLocaleString("en-GB") });
    side.replaceChildren(again ? time : alone ? "" : avatar(app, author, "big"));
    who.replaceChildren(...(again ? [] : [element("b", "", alone ? "guri" : author), time, ...(writtenBy(message) ? [element("small", "quiet", writtenBy(message))] : [])]));
    who.hidden = again;
  }
  acts.hidden = Boolean(child);
  drawQuoted(quoted, quote);
  answers.hidden = !thread;
  if (thread && isNew(node, "thread", thread.count)) answers.replaceChildren(icon("message", { size: 13 }), answersOf(thread));
  if (together) drawTogether(words, together, app);
  else if (isNew(node, "text", child ? [child.name, child.status, child.count, child.last, peek, doing] : [text, images])) words.replaceChildren(...(child ? [cardNode(child, peek, doing, app)] : messageNodes(app, { text: text?.trim() ? text : "(no reply)", images })));
}

/**
 * @param {object} options
 * @param {HTMLElement} options.scroll
 * @param {HTMLElement} options.thread
 * @param {HTMLElement} options.pinned
 * @param {HTMLElement} options.latest the button that goes to the end
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {any} options.work what followWork() gives
 * @param {(child: any) => any} options.peek what createPeeks() gives
 * @param {{ stop: () => void, say: (text: string) => void, find: (from: Element) => void, mention: () => void, redraw: () => void, close: () => void, write: () => void }} options.on `close` gives the keys back to the field, and `write` too, although it opens the keyboard of a phone
 */
export function createThread({ scroll, thread, pinned, latest, app, navigation, work, peek, on }) {
  const { state } = app;
  const empty = element("div", "empty");
  const messages = element("div", "messages");
  const machines = element("div", "machines");
  const line = workNode(on.stop);
  const clickEdits = createEdits({ app, navigation, redraw: on.redraw, close: on.close });
  const unfolded = new Set(); // the first message of the tasks that are seen one by one
  let shown; // the channel on the screen
  let working;
  let found = navigation.center.found();

  thread.append(empty, messages, machines);

  /** What to do where there is nothing to read. */
  function drawEmpty(isEmpty) {
    const name = app.placeName(state.channel);
    const agents = app.places().filter((place) => place.name.startsWith("@") && isAgent(app, place.name.slice(1))).slice(0, 3);
    const answers = isAgent(app, name.split("/")[0].slice(1));
    const task = app.places().find(({ id }) => id === state.channel)?.task;
    empty.hidden = !isEmpty;
    if (!isEmpty || !isNew(empty, "what", [state.channel, name, agents.map((agent) => agent.name)])) return;
    const find = button("find", "button primary", icon("search", { size: 15 }), "Go to or create a channel");
    const talk = agents.map(({ id, name: agent }) => Object.assign(button("open", "button", avatar(app, agent), agent.slice(1)), { channel: id }));
    empty.replaceChildren(...(state.channel === null ? [
      element("h2", "", "No channel is open"),
      element("p", "", "Channels are where people and agents work on the same thing. A direct message is private."),
      element("div", "choices", find, ...talk),
    ] : task ? [
      avatar(app, task.agent, "big"),
      element("h2", "", name.split("/").at(-1)),
      element("p", "", `Here you see how ${task.agent} does this task. What you write below, it reads.`),
    ] : name.startsWith("@") ? [
      avatar(app, name, "big"),
      element("h2", "", name.slice(1)),
      element("p", "", answers ? "This conversation is private. Write below and it answers here." : "Only the two of you read this conversation."),
      element("div", "choices", ...(answers ? ["What can you do?", "What did you do today?"] : []).map((text) => button("say", "button", text))),
    ] : [
      element("h2", "", `This is the start of ${name}`),
      element("p", "", "Everybody in the channel reads what is written here. Name an agent and it answers."),
      element("div", "choices", button("mention", "button", icon("at-sign", { size: 15 }), "Name an agent")),
    ]));
  }

  const nodes = () => [...messages.children].filter(({ message }) => message);

  /** The first message that can be seen, and where. New things above it, like an answer that arrives late, do not move it. */
  function anchor() {
    const top = scroll.getBoundingClientRect().top;
    const node = nodes().find((one) => one.getBoundingClientRect().bottom > top);
    return node && { node, at: node.getBoundingClientRect().top };
  }

  function howOf({ message, again, tasks, text }) {
    const { child } = message.content;
    if (tasks) {
      const picked = tasks.find(({ id }) => id === navigation.picked())?.id;
      return { again, picked: false, together: { tasks, text, picked, open: picked !== undefined || unfolded.has(message.id) } };
    }
    const doing = child && app.work(child.id);
    return { again, picked: message.id === navigation.picked(), peek: child && peek(child), doing: doing?.bot };
  }

  function update() {
    const doing = app.work(state.channel);
    const same = shown === state.channel;
    const place = same && state.scroll > AT_END ? anchor() : undefined;

    working = doing;
    const queued = new Set(work.queued(state.channel).map(({ id }) => id));
    const list = state.channel === null ? [] : app.messages(state.channel).filter(({ id }) => !queued.has(id)).map((message) => ({ ...message, waiting: false }));
    const blocks = blocksOf(withTasks(threadOf(list, Boolean(doing))), Boolean(doing));
    drawEmpty(!blocks.length && !queued.size);
    keep(messages, blocks, {
      key: ({ key }) => key,
      make({ type, at }) {
        if (type === "message" || type === "tasks") return messageNode();
        if (type === "reply") return element("article", "message reply", element("div", "side"), element("div", "body", element("div", "who"), line.node));
        return type === "day" ? element("div", "day", element("span", "", dayName(at))) : element("div", "day cleared", element("span", "", "Agents start fresh from here"));
      },
      update(node, block) {
        const { type, message, tasks } = block;
        if (message) {
          node.tasks = tasks;
          updateMessage(node, message, howOf(block), app);
          updateEdits(node.querySelector(".edits"), message);
        }
        if (type !== "reply" || !isNew(node, "who", [doing.bot, doing.color])) return;
        node.children[0].replaceChildren(avatar(app, doing.bot, "big"));
        node.querySelector(".who").replaceChildren(element("b", "", doing.bot));
      },
    });
    tick();
    const chosen = navigation.center.chosen();
    for (const node of nodes()) node.classList.toggle("chosen", `message ${node.message.id}` === chosen);
    if (place?.node.isConnected) scroll.scrollTop += place.node.getBoundingClientRect().top - place.at;
    else scroll.scrollTop = scroll.scrollHeight - scroll.clientHeight - (state.scroll ?? 0);
    shown = state.channel;
    if (found !== navigation.center.found()) showFound(messages.querySelector(".chosen"));
    else if (isNew(messages, "chosen", chosen)) messages.querySelector(".chosen")?.scrollIntoView({ block: "nearest" });
    follow();
  }

  function showFound(node) {
    found = navigation.center.found();
    node?.scrollIntoView({ block: "center" });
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

  /** The last message of a person that starts above the screen stays at the top, and the way to the end stays below. */
  function follow() {
    const top = scroll.getBoundingClientRect().top;
    const asked = nodes().filter(({ message }) => message.person && !message.content.child).findLast((node) => node.getBoundingClientRect().top < top - 4);
    latest.hidden = !(state.scroll > scroll.clientHeight / 2);
    pinned.hidden = !asked;
    if (pinned.hidden) return;
    pinned.message = asked;
    const { author, color, content } = asked.message;
    if (isNew(pinned, "message", [author, color, content.text])) pinned.replaceChildren(avatar(app, author), element("span", "", content.text));
  }

  let height = scroll.clientHeight;

  scroll.addEventListener("scroll", () => {
    if (scroll.clientHeight !== height) return; // it was the field that grew, and not the person
    state.scroll = Math.max(0, scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop);
    follow();
  });
  new ResizeObserver(() => {
    height = scroll.clientHeight;
    scroll.scrollTop = scroll.scrollHeight - height - (state.scroll ?? 0);
  }).observe(scroll);
  pinned.addEventListener("click", () => pinned.message.scrollIntoView({ block: "center" }));
  latest.addEventListener("click", () => { scroll.scrollTop = scroll.scrollHeight; });
  thread.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    if (!pressed || clickEdits(pressed, pressed.closest(".message")?.message)) return;
    if (pressed.act === "quote" || pressed.act === "thread") answer(pressed.closest(".message").message.id, pressed.act[0]);
    else if (pressed.act === "find-quoted") navigation.find(pressed.closest(".message").message.content.quote);
    else if (pressed.act === "more") showActs(pressed, pressed.closest(".message"));
    else if (pressed.act === "card") navigation.open(pressed.closest(".message").message.content.child.id);
    else if (pressed.act === "open" || pressed.act === "task") navigation.open(pressed.channel);
    else if (pressed.act === "together") {
      const { id } = pressed.closest(".message").message;
      if (!unfolded.delete(id)) unfolded.add(id);
      on.redraw();
    } else if (pressed.act === "find") on.find(pressed);
    else if (pressed.act === "mention") on.mention();
    else if (pressed.act === "say") on.say(pressed.textContent);
  });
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
      }).flatMap(({ message, tasks = [message] }) => tasks).map(({ id, content }) => ({ id, channel: content.child.id }));
    },
    page: (direction) => scroll.scrollBy(0, direction * scroll.clientHeight / 2),
  };
}
