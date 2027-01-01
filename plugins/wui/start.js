/** The start of a phone, which has no sidebar in sight: what waits for the person, and a way to each channel and to each one of the team. The first time, what to ask for. */
import { shownName } from "/ui.js";
import { avatar } from "./avatar.js";
import { button, element, hide } from "./element.js";
import { icon } from "./icon.js";
import { isNew, keep } from "./keep.js";
import { callsMark } from "./news.js";
import { leadOf } from "./rows.js";

/** What a first message can be, and all that it says. */
const IDEAS = {
  "Follow some competitors": "Follow the prices of our competitors and tell me what changes.",
  "Review the changes of a repository": "Review each change of our repository before it is merged.",
  "Keep what we read": "Keep a summary of each article that I send.",
};

/** A button that does `run`. */
const does = (run, className, ...children) => Object.assign(button("", className, ...children), { run });

/**
 * @param {object} options
 * @param {HTMLElement} options.node
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {{ seek: (from: Element, start: string) => void, settings: (section: string) => void, ask: (text: string, ideas: string[]) => void, redraw: () => void }} options.on
 */
export function createStart({ node, app, navigation, on }) {
  const count = element("small");
  const cards = element("div", "cards");
  const needs = element("section", "needs", element("h2", "", "Needs attention ", count), cards);
  const hello = element("section", "hello");
  const [channels, team] = [element("div"), element("div")];
  node.append(needs, hello, element("div", "columns", element("section", "", element("h2", "", "Channels"), channels), element("section", "", element("h2", "", "Team"), team)));
  node.addEventListener("click", ({ target }) => target.closest("button")?.run?.());

  /** One that has one answer is answered here, and the others where they are. */
  function jobOf({ id, agent, title, text }) {
    const asked = navigation.question.shown(id);
    const options = asked && !asked.many ? asked.choices.filter(({ number }) => number) : [];
    return { id, agent, title, text: asked?.text ?? text, options: options.map(({ title: said }) => said), run: () => navigation.open(id), pick(at) {
      options[at].run();
      on.redraw();
    } };
  }

  function keyOf({ name, lacks: { title, to } }) {
    const can = app.can("owner");
    return { id: "key", agent: name, title: `${shownName(app, name)} cannot answer yet`, text: can ? `It needs the ${title}.` : `It needs the ${title}, which the owner of this guri adds.`, options: can ? ["Add the key"] : [], run: () => can && on.settings(to), pick: () => on.settings(to) };
  }

  function updateCard(card, { agent, title, text, options, run, pick }) {
    Object.assign(card, { run, pick });
    if (!isNew(card, "card", [agent, app.colorOf(agent), title, text, options])) return;
    card.replaceChildren(
      does(() => card.run(), "need-open", element("span", "need-of", avatar(app, agent), element("b", "", title)), element("span", "need-text", text)),
      element("div", "need-options", ...options.map((said, at) => does(() => card.pick(at), "button", said))),
    );
  }

  const rowNode = (row) => does(() => navigation.open(row.id), "place-row", element("span", "lead"), element("span", "place-said", element("span", "place-name", element("span", "name"), callsMark()), element("small")));
  function updateRow(one, row) {
    const { name, title, fresh, notifies, text, depth, private: isPrivate, picture } = row;
    const [lead, { children: [{ children: [said, mark] }, small] }] = one.children;
    hide(mark, !notifies);
    one.classList.toggle("unseen", fresh);
    if (!isNew(one, "row", [name, title, text, depth, isPrivate, picture, app.colorOf(name.slice(1))])) return;
    lead.replaceChildren(leadOf(row, app));
    said.textContent = depth ? title : title.replace(/^[@#]/, "");
    small.textContent = text;
    one.style.setProperty("--depth", depth);
  }
  const addNode = ({ title, run }) => does(() => run(), "place-row", element("span", "lead", icon("plus", { size: 20 })), element("span", "name", title));
  const fill = (list, rows) => keep(list, rows, { key: ({ id }) => id, make: (row) => row.run ? addNode(row) : rowNode(row), update: (one, row) => { if (!row.run) updateRow(one, row); } });

  function updateHello(isFirst) {
    const agent = app.agents().find(({ model }) => model)?.name;
    hide(hello, !isFirst || !agent);
    if (hello.hidden || !isNew(hello, "hello", [agent, app.colorOf(agent)])) return;
    const ideas = Object.entries(IDEAS).map(([title, text]) => does(() => {
      app.aim(app.places().find(({ name }) => name === `@${agent}`).id);
      on.ask(text, Object.values(IDEAS));
    }, "idea", title));
    hello.replaceChildren(avatar(app, agent), element("h1", "", navigation.greeting), element("p", "", `Tell ${shownName(app, agent)}, and it opens the channels and agents it needs.`), ...ideas);
  }

  return {
    update(isSeen) {
      hide(node, !isSeen);
      if (!isSeen) return;
      const { needs: jobs, channels: open, team: others, isFirst, keyless } = navigation.start();
      const all = [...(keyless ? [keyOf(keyless)] : []), ...jobs.map(jobOf)];
      hide(needs, !all.length);
      count.textContent = all.length;
      keep(cards, all, { key: ({ id }) => id, make: () => element("article", "need"), update: updateCard });
      updateHello(isFirst);
      fill(channels, open.length || !app.can("member") ? open : [{ id: "new", title: "New channel", run: () => on.seek(channels, "#") }]);
      fill(team, isFirst && app.can("admin") ? [...others, { id: "invite", title: "Invite somebody", run: () => on.settings("team") }] : others);
    },
  };
}
