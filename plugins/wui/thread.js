/** The conversation: its messages, the work of who answers, and the last question while its answer is read. */
import { machineLines, threadOf, when } from "/ui.js";
import { avatar, isAgent } from "./avatar.js";
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { isNew, keep } from "./keep.js";
import { markdownNodes } from "./markdown.js";
import { clock } from "./routine.js";
import { workNode } from "./work.js";

const TOGETHER_MS = 5 * 60_000; // two messages of the same author closer than this are one block
const AT_END = 1; // pixels

const timeOf = (at) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const dayOf = (at) => new Date(at).toDateString();

function dayName(at) {
  const day = new Date(at);
  const today = new Date();
  const days = Math.round((today.setHours(0, 0, 0, 0) - new Date(day).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return day.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", ...(day.getFullYear() !== today.getFullYear() && { year: "numeric" }) });
}

/** What threadOf() says, with the days, and which messages go under the name of the one above. */
export function blocksOf(items, busy) {
  const blocks = [];
  let previous;
  for (const { type, message } of items) {
    if (type === "reply") {
      if (busy) blocks.push({ key: "reply", type });
      if (busy) previous = undefined;
      continue;
    }
    if (type === "cleared") {
      blocks.push({ key: "cleared", type });
      previous = undefined;
      continue;
    }
    if (!previous?.at || dayOf(previous.at) !== dayOf(message.at)) {
      if (previous || dayOf(message.at) !== dayOf(Date.now())) blocks.push({ key: `day ${message.id}`, type: "day", at: message.at });
      previous = undefined;
    }
    const again = previous?.author === message.author && ![previous, message].some(({ content }) => content.system || content.routine) && Math.abs(message.at - previous.at) < TOGETHER_MS;
    blocks.push({ key: message.id, type, message, again });
    previous = message;
  }
  return blocks;
}

function messageNode() {
  return element("article", "message", element("div", "side"), element("div", "body", element("div", "who"), element("div", "text")));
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

/** What a routine asked, or a new one: nobody wrote it now, so it is a line and not a message. */
function routineNodes({ id, author, at, content: { routine, text } }) {
  const isNewOne = routine === id;
  const asks = isNewOne ? text.split(" · ").slice(3).join(" · ") || text : text; // it says its times first
  return [button("routine", "asks", asks), element("small", "", ` · ${isNewOne ? `a routine of ${author}` : "asked by a routine"} · ${timeOf(at)}`)];
}

/** @param {{ again: boolean, picked: boolean, peek?: any, doing?: string }} how `peek` is what createPeeks() knows of its subchannel, and `doing` who works there */
function updateMessage(node, message, { again, picked, peek, doing }, app) {
  const { person, author, at, color, content: { system, child, text, routine } } = message;
  const [side, body] = node.children;
  const [who, words] = body.children;
  const alone = system && !person;

  node.message = message;
  node.className = "message";
  for (const [kind, is] of Object.entries({ person, again, system: alone, picked, event: routine })) node.classList.toggle(kind, Boolean(is));
  if (isNew(node, "who", [author, at, color, again, alone])) {
    const time = Object.assign(element("time", "", timeOf(at)), { dateTime: new Date(at).toISOString(), title: new Date(at).toLocaleString("en-GB") });
    side.replaceChildren(routine ? clock() : again ? time : alone ? "" : avatar(app, author, "big"));
    who.replaceChildren(...(again ? [] : [element("b", "", alone ? "guri" : author), time]));
    who.hidden = again || Boolean(routine);
  }
  if (isNew(node, "text", child ? [child.name, child.status, child.count, child.last, peek, doing] : text)) words.replaceChildren(...(child ? [cardNode(child, peek, doing, app)] : routine ? routineNodes(message) : markdownNodes(text?.trim() ? text : "(no reply)")));
}

/**
 * @param {object} options
 * @param {HTMLElement} options.scroll
 * @param {HTMLElement} options.thread
 * @param {HTMLElement} options.pinned
 * @param {HTMLElement} options.latest the button that goes to the end
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {any} options.work what createWork() gives
 * @param {(child: any) => any} options.peek what createPeeks() gives
 * @param {{ stop: () => void, routine: (id: number) => boolean, say: (text: string) => void, find: (from: Element) => void, mention: () => void }} options.on
 */
export function createThread({ scroll, thread, pinned, latest, app, navigation, work, peek, on }) {
  const { state } = app;
  const empty = element("div", "empty");
  const messages = element("div", "messages");
  const machines = element("div", "machines");
  const line = workNode(on.stop);
  let shown; // the channel on the screen
  let working;

  thread.append(empty, messages, machines);

  /** What to do where there is nothing to read. */
  function drawEmpty(isEmpty) {
    const name = app.placeName(state.channel);
    const agents = app.places().filter((place) => place.name.startsWith("@") && isAgent(app, place.name.slice(1))).slice(0, 3);
    const answers = isAgent(app, name.split("/")[0].slice(1));
    empty.hidden = !isEmpty;
    if (!isEmpty || !isNew(empty, "what", [state.channel, name, agents.map((agent) => agent.name)])) return;
    const find = button("find", "button primary", icon("search", { size: 15 }), "Go to or create a channel");
    const talk = agents.map(({ id, name: agent }) => Object.assign(button("open", "button", avatar(app, agent), agent.slice(1)), { channel: id }));
    empty.replaceChildren(...(state.channel === null ? [
      element("h2", "", "No channel is open"),
      element("p", "", "Channels are where people and agents work on the same thing. A direct message is private."),
      element("div", "choices", find, ...talk),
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

  function howOf(message, again) {
    const { child } = message.content;
    const doing = child && app.work(child.id);
    return { again, picked: message.id === navigation.picked(), peek: child && peek(child), doing: doing?.bot };
  }

  function update() {
    const doing = app.work(state.channel);
    const same = shown === state.channel;
    const place = same && state.scroll > AT_END ? anchor() : undefined;

    working = doing;
    const queued = new Set(state.channel === null ? [] : work.queued(state.channel).map(({ id }) => id));
    const list = state.channel === null ? [] : app.messages(state.channel).filter(({ id }) => !queued.has(id)).map((message) => ({ ...message, waiting: false }));
    const blocks = blocksOf(threadOf(list, Boolean(doing)), Boolean(doing));
    drawEmpty(!blocks.length && !queued.size);
    keep(messages, blocks, {
      key: ({ key }) => key,
      make({ type, at }) {
        if (type === "message") return messageNode();
        if (type === "reply") return element("article", "message reply", element("div", "side"), element("div", "body", element("div", "who"), line.node));
        return type === "day" ? element("div", "day", element("span", "", dayName(at))) : element("div", "day cleared", element("span", "", "Agents start fresh from here"));
      },
      update(node, { type, message, again }) {
        if (type === "message") updateMessage(node, message, howOf(message, again), app);
        if (type !== "reply" || !isNew(node, "who", [doing.bot, doing.color])) return;
        node.children[0].replaceChildren(avatar(app, doing.bot, "big"));
        node.querySelector(".who").replaceChildren(element("b", "", doing.bot));
      },
    });
    tick();
    if (place?.node.isConnected) scroll.scrollTop += place.node.getBoundingClientRect().top - place.at;
    else scroll.scrollTop = scroll.scrollHeight - scroll.clientHeight - (state.scroll ?? 0);
    shown = state.channel;
    follow();
  }

  function tick() {
    if (working) line.update(working, work.lasts(state.channel));
    const lines = working ? [] : machineLines(app.machines(state.channel)).map(({ text }) => text);
    if (isNew(machines, "lines", lines)) machines.replaceChildren(...lines.map((text) => element("p", "", text)));
  }

  /** The last message of a person that starts above the screen stays at the top, and the way to the end stays below. */
  function follow() {
    const top = scroll.getBoundingClientRect().top;
    const asked = nodes().filter(({ message }) => message.person && !message.content.child && !message.content.routine).findLast((node) => node.getBoundingClientRect().top < top - 4);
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
    if (pressed?.act === "card") navigation.open(pressed.closest(".message").message.content.child.id);
    else if (pressed?.act === "open") navigation.open(pressed.channel);
    else if (pressed?.act === "find") on.find(pressed);
    else if (pressed?.act === "mention") on.mention();
    else if (pressed?.act === "say") on.say(pressed.textContent);
    else if (pressed?.act === "routine") {
      const { routine } = pressed.closest(".message").message.content;
      if (!on.routine(routine)) pressed.classList.toggle("whole"); // it is not there anymore
    }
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
      }).map(({ message }) => ({ id: message.id, channel: message.content.child.id }));
    },
    page: (direction) => scroll.scrollBy(0, direction * scroll.clientHeight / 2),
  };
}
