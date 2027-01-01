/** The settings, in the place of the conversation: the sections at the left, and the options of the one that is open. */
import { FRAME, colorOf, createPanel, isLink, isPalette, paletteOf, placeIn, saidApart, tryColors, when } from "guri/ui";
import { CORNER, LOW, animal, arrow, avatar, button, col, icon, iconButton, linkText, longField, row, text } from "./elements.js";
import { signs } from "./keys.js";
import { createShades } from "./shades.js";
import { LIGHTS } from "./sides.js";
import { WIDTH } from "./views.js";

const ICONS = { machines: "computer", profile: "user", accounts: "link", notifications: "bell", colors: "drop", shortcuts: "keyboard", sidebars: "panel-left", team: "users", plugins: "plug", advanced: "sliders", encryption: "lock", errors: "code" };
const LINE = { sides: [1, 0, 0, 0], pt: 13, minh: 51 };

const short = (value) => text(value, { color: "quiet", cut: true, maxw: 380 });
const LONG = "long text";
const lineOf = ({ name }) => `line ${name}`;
const small = (label, action, ink) => button(label, action, "", { small: true, ink });

/** By type, what is at the end of the row of an option. `at` finds the option again. */
const CONTROLS = {
  text: ({ value, kind, to, label = "Change" }) => [value !== "" && kind !== "long" && (isLink(String(value)) ? linkText : text)(String(value ?? ""), { color: isLink(String(value)) ? "text" : "quiet", anywhere: true, right: true, maxw: 364 }), to && small(label, ["set", "section", to])],
  write: ({ title, name, value, kind, min, max }, at, isNew) => kind === "long" ? [small("Edit", ["set", "write", at])] : [
    isNew && button("Save", ["set", "line", at], "primary", { small: true, key: `save ${name}` }),
    row({ w: kind === "number" ? 84 : 180, h: 28, px: 9, radius: CORNER.small, border: "strong", focused: "accent", fill: "raised", ...(kind === "number" && { help: `From ${min} to ${max}` }) }, { t: "field", key: lineOf({ name }), value: String(value ?? ""), label: title, color: "text", wide: true, right: kind === "number", submit: ["set", "line", at], ...(isNew && { keys: { escape: ["set", "restore", at] } }) }),
  ],
  color: ({ value, choices }, at) => [
    row({ gap: 10 }, choices.map((one, i) => row({ key: `dot ${at} ${i}`, w: 20, h: 20, radius: 10, round: true, fill: one.color, role: "radio", label: one.title, help: one.title, checked: one.value === value, do: ["set", "pick", at, i] }, one.value === value && col({ pin: [-4, -4, -4, -4], radius: 14, round: true, border: "text" })))),
    small("Another", ["set", "shade", at]),
  ],
  choice: ({ value, choices }, at, _isNew, isChoosing) => [row({ key: `choose ${at}`, h: 26, px: 10, gap: 5, radius: CORNER.small, fill: "raised", border: "strong", hover: "hover", shadow: LOW, role: "button", label: "Choose", do: ["set", "choose", at] }, text(choices.find((one) => one.value === value)?.title ?? "none", { size: 13, weight: 500, cut: true, maxw: 220 }), arrow(isChoosing, { size: 13 }))],
  switch: ({ title, value, now, to }, at) => [to && iconButton("gear", "Options", ["set", "section", to], { key: `gear ${to}`, size: 16 }), now !== undefined && short(value ? "not on yet" : "not off yet"), row({ key: `switch ${at}`, w: 36, h: 22, pad: 3, radius: 11, round: true, fill: "strong", role: "switch", label: title, checked: Boolean(value), do: ["set", "turn", at] }, col({ pin: [0, 0, 0, 0], radius: 11, round: true, fill: "text", shown: Boolean(value) }), col({ w: 16, h: 16, radius: 8, round: true, x: value ? 14 : 0, fill: "back", shadow: "knob" }))],
  picture: ({ change, remove }, at) => [remove && small(remove.label, ["set", "remove", at]), change && small("Change", ["set", "picture", at])],
  secret: ({ value, remove }, at) => [remove && small(remove.label, ["set", "remove", at]), small(value ? "Change" : "Connect", ["set", "secret", at])],
  keys: ({ keys, pair }, at) => [small(keys, ["set", "wait", at]), pair && small(pair.keys, ["set", "wait", pair.at])],
  action: ({ label, danger, copy, remove }, at) => [copy && small("Copy", ["set", "copy", at]), remove && small(remove.label, ["set", "remove", at]), small(label, ["set", "action", at], danger ? "bad" : "text")],
};

/** It takes its whole box, with what it says in one line. */
const meterNode = ({ title, value, text: said }) => col({ wide: true, gap: 4, role: "meter", label: `${title}: ${said}` },
  row({ gap: 8, wide: true }, text(title, { size: 12, color: "quiet", grow: 1 }), text(said, { size: 12 })),
  row({ wide: true, h: 4, radius: 2, fill: "line" }, col({ grow: value, basis: 0, h: 4, radius: 2, fill: "text" }), col({ grow: 1 - value, basis: 0 })));

/** A box of the map: a click on it opens what else there is to say of it, and what can be done with it. */
function nodeBox({ name, title, state, off, load, about, agents, options }, fill, { opened, nodeOf }) {
  const isOpen = opened.has(name);
  const more = (said) => said && text(said, { size: 12, color: "quiet", wrap: true });
  return col({ radius: CORNER.large, border: fill ?? "strong", wide: true },
    col({ key: `box ${name}`, gap: 6, px: 12, py: 10, radius: CORNER.large, wide: true, hover: "hover", role: "button", label: title, expanded: isOpen, do: ["set", "fold", name] },
      text(title, { weight: 500, wrap: true }), text(state, { size: 12, color: off ? "bad" : "quiet", wrap: true }), load.map(meterNode), isOpen && about.map(more),
      agents.filter(({ asleep }) => isOpen || !asleep).map((agent) => col({ gap: 4, sides: [1, 0, 0, 0], border: "line", pt: 6, wide: true }, text(agent.title, { size: 13, wrap: true }), isOpen && more(agent.help), agent.load.map(meterNode)))),
    isOpen && options.map((option) => nodeOf(option, option.type === "action")));
}

/** The computers around the one of the gateway, each with a line to it. The ones of a side share one that goes from the first to the last. */
function mapNode({ middle, around }, how) {
  const line = () => row({ w: 20, h: 1, fill: "strong" });
  const half = (is) => col({ w: 1, grow: 1, basis: 0, ...(is && { fill: "strong" }) });
  const side = (part) => {
    const boxes = around.filter((_, i) => i % 2 === part);
    return col({ grow: 1, basis: 0, shrink: true }, boxes.map((one, i) => {
      const box = col({ grow: 1, basis: 0, shrink: true, py: 6 }, nodeBox(one, undefined, how));
      const out = col({ w: 20 }, col({ grow: 1, basis: 0 }), line(), col({ grow: 1, basis: 0 }));
      const trunk = boxes.length > 1 && col({ w: 1, tall: true }, half(i > 0), half(i < boxes.length - 1));
      return row({ wide: true }, ...(part ? [trunk, out, box] : [box, out, trunk]));
    }));
  };
  return row({ key: "option map", role: "figure", label: "Computers", middle: true, wide: true, py: 6, px: 16 }, side(0),
    row({ middle: true, grow: 1, basis: 0, shrink: true }, around.length > 0 && line(), col({ grow: 1, basis: 0, shrink: true }, nodeBox(middle, "quiet", how)), around.length > 1 && line()), side(1));
}

/** A small screen in the colors that come out of three: the frame, a sidebar with what is chosen and what waits, and a page with something sunk, something on it and something that floats. */
function lookNode(colors, props) {
  const { light, dark } = paletteOf(colors);
  const box = (name, more, ...inside) => col({ fill: `${light[name]}|${dark[name]}`, radius: 3, ...more }, inside);
  return row({ h: 82, ...props, pad: 4, gap: 4, middle: false, radius: CORNER.medium, fill: `${light.s1}|${dark.s1}` },
    box("s2", { grow: 34, basis: 0, tall: true, px: 4.2, pt: 5.8, gap: 4, radius: CORNER.mark }, box("s6", { h: 9.5, wide: true }), box("wait", { h: 9.5, wide: true }), box("quiet", { w: 20, h: 3, radius: 1.5 })),
    box("s4", { grow: 63, basis: 0, tall: true, px: 7, pt: 7, gap: 5, radius: CORNER.mark }, box("s3", { h: 13.5, wide: true }), box("s5", { h: 13.5, wide: true }), box("s7", { pin: [null, 5.5, 6.5, null], w: 35, h: 25, shadow: "dot" })));
}

/** The ones to choose, each with its picture, and the three colors apart to choose others. */
const paletteNode = ({ title, value, choices, own }, at) => col({ key: `option ${at}`, gap: 12, px: 16, py: 16, wide: true, role: "group", label: title },
  row({ gap: 12, wide: true }, choices.map(({ title: name, value: colors }, i) => {
    const isIt = isPalette(colors, value);
    return col({ key: `look ${name}`, grow: 1, basis: 0, shrink: true, pad: 6, pb: 8, gap: 8, radius: CORNER.large, hover: "hover", role: "radio", label: name, checked: isIt, do: ["set", "look", at, i], ...(isIt && { border: "text", thick: 2 }) }, lookNode(colors, { wide: true }), text(name, { weight: 500, px: 4 }));
  })),
  row({ key: "look own", gap: 14, pad: 6, wide: true, radius: CORNER.large, ...(own.isChosen && { border: "text", thick: 2 }) }, lookNode(value, { w: 127.5, h: 79.5 }), text(own.title, { weight: 500, grow: 1 }),
    row({ gap: 6 }, own.parts.map(({ name, title: said }) => row({ key: `part ${name}`, h: 26, px: 10, gap: 5, radius: CORNER.small, border: "strong", fill: "raised", hover: "hover", shadow: LOW, role: "button", label: said, do: ["set", "part", at, name] },
      col({ w: 14, h: 14, radius: 7, round: true, fill: value[name] }), text(said, { size: 13, weight: 500 }))))));

/** `now` says whether what is written is new, what is wrong with it, and the field of a long text while it is written. */
function optionNode(option, at, first, now, lead) {
  const { title, help, note, type, kind, value } = option;
  const { isNew, isChoosing, isWaiting, problem, form } = now;
  return col({ key: `option ${at}`, gap: 20, px: 16, py: 12, minh: 50, middle: !form, wide: true, ...(!first && LINE) }, row({ gap: 20, wide: true }, lead,
    col({ grow: 1, basis: 0, shrink: true }, text(title, { weight: 500, cut: true }), help && text(help, { size: 13, color: "quiet", wrap: true }), kind === "long" && value && !form && text(value, { size: 13, wrap: true, lines: 4, pt: 6 }), note && text(note, { size: 13, color: "warn", wrap: true }), isWaiting && text("Press the new one. Escape leaves it as it was, and Backspace goes back to the usual one", { size: 13, color: "quiet", wrap: true }), problem && text(problem, { size: 13, color: "bad", wrap: true, role: "status" })),
    !form && row({ gap: 8 }, CONTROLS[type](option, at, isNew, isChoosing).map((node) => node && { ...node, label: node.label && node.t === "row" && title ? `${node.label}: ${title}` : node.label }))), form);
}

/**
 * @param {{ app: any, window: any, focus: (key: string) => void, form: any, menu: any, shortcuts: any, redraw: () => void, here: (name: string) => any }} options `shortcuts` is what navigation.shortcuts has, and `here` gives the switch of a program of this computer
 */
export function createSettings({ app, window, focus, form, menu, shortcuts, redraw, copy, here }) {
  const panel = createPanel({ app, redraw });
  const shades = createShades();
  const opened = new Set(); // the ones of a list, by name
  let shown = []; // each option that is drawn, by its number
  const starts = new Map(); // what each short field had, by its key
  const problems = new Map(); // what is wrong in each option, by name
  let writing; // the long text that is written, with its option, or nothing
  let waiting; // the name of the shortcut that waits for a combination
  let at; // the section that is open, or nothing if the settings are not
  let fromMenu = false; // it was opened there
  let attends = false; // the keys go to the section that is open once it is known

  const place = () => placeIn(panel.read().sections, at, fromMenu);

  /** @returns {Promise<string | undefined>} what is wrong */
  async function send({ title, type }, change, given, signal) {
    try {
      const { text: said, copy } = await panel.change(change, given, { signal, show: () => form.tell("Choose your account in the page that opened in your browser, and then this goes on by itself.") });
      if (copy) setTimeout(() => form.open({ title, help: saidApart(said, copy), command: copy })); // when the one that asked is closed
      else if (said && ["action", "secret", "keys"].includes(type)) app.state.notice = said;
    } catch ({ message, account }) {
      if (!account?.locked) return message;
      setTimeout(() => unlock(message, () => send({ title, type }, change, given)));
    }
  }

  /** A session that began with another service does not have the key of the accounts, which only the password gives. */
  const unlock = (help, then) => form.open({ title: "Write your password", help, label: "Go on", fields: [{ name: "password", title: "Your password", type: "secret" }], save: (given) => panel.change({ path: "PUT /sessions/current/password" }, given).then(then, ({ message }) => message) });

  /** For what has no dialog to say it in. */
  async function save(...what) {
    app.state.notice = await send(...what) ?? app.state.notice;
    redraw();
  }
  /** A question if there is nothing to write. */
  const ask = ({ title, help, confirm, command, folder, fields, label = "Save", danger, ...option }) => {
    const leaving = new AbortController();
    form.open({ title, label, danger, ...(fields?.length ? { help, confirm, command, fields } : { help: confirm, folder }), cancel: () => leaving.abort(), save: (given) => send({ title, ...option }, option.change, given, leaving.signal) });
  };

  /** What a person wrote in a short field and did not save. */
  const isNew = (option) => option.type === "write" && window.field(lineOf(option)).n > 0 && window.field(lineOf(option)).text !== String(option.value ?? "");

  /** The value can change in another screen while its field is here. */
  function follow(option) {
    const key = lineOf(option);
    const value = String(option.value ?? "");
    if (starts.has(key) && starts.get(key) !== value && [starts.get(key), ""].includes(window.field(key).text)) window.write(key, value);
    starts.set(key, value);
  }

  function stopWriting() {
    if (!writing) return;
    window.forget(LONG);
    writing = undefined;
    focus("");
  }

  function stopWaiting() {
    problems.delete(waiting);
    waiting = undefined;
  }

  /** What was written and not saved stays in no section. */
  function clean() {
    stopWriting();
    window.forget(...starts.keys());
    starts.clear();
    problems.clear();
    app.state.notice = "";
  }

  /** What is `bare` is drawn without its title, and keeps it for what asks before doing it. */
  const nodeOf = (option, first, bare) => {
    if (option.type === "map") return mapNode(option, { opened, nodeOf: (one, isBare) => nodeOf(one, undefined, isBare) });
    if (option.type === "write" && option.kind !== "long") follow(option);
    if (option.type === "palette") return paletteNode(option, shown.push(option) - 1);
    const isHere = writing?.name === option.name;
    const keysOf = (one) => ({ ...one, keys: waiting === one.name ? "Press the keys…" : signs(shortcuts.textOf(one.value), window.main) });
    const at = shown.push(option) - 1;
    const pair = option.pair && { ...keysOf(option.pair), at: shown.push(option.pair) - 1 };
    const isWaiting = Boolean(waiting) && [option.name, pair?.name].includes(waiting);
    const drawn = option.type === "keys" ? { ...keysOf(option), pair } : bare ? { ...option, title: "" } : option;
    const lead = option.type === "color" ? animal(option.who, option.value ?? colorOf(app, option.who), 34) : option.type === "picture" && avatar(app, option.who, 34);
    return optionNode(drawn, at, first, { isChoosing: menu.isAt(`choose ${at}`), isWaiting, isNew: isNew(option), problem: problems.get(option.name) || problems.get(pair?.name), form: isHere && longField(LONG, { label: option.title, value: writing.start, line: 21, problem: writing.problem }, ["set", "keep"], ["set", "stop"]) }, lead);
  };

  /** Some of the three colors, which are seen at once: what cannot be saved goes away again. */
  async function paint(option, given) {
    tryColors(app, given);
    const problem = await send(option, option.change, given);
    if (problem) {
      app.state.notice = problem;
      tryColors(app);
    }
    redraw();
  }

  const does = {
    section(name, isMenu = false) {
      clean();
      [at, fromMenu] = [name, isMenu];
    },
    leave() {
      clean();
      shades.act("close");
      at = undefined;
      focus("draft");
    },
    step(by) {
      const { listed: all, lit } = place();
      does.section(all[(all.indexOf(lit) + by + all.length) % all.length]?.name, true);
    },
    fold(name) { if (!opened.delete(name)) opened.add(name); },
    write(i) {
      stopWriting();
      writing = { name: shown[i].name, start: shown[i].value ?? "", option: shown[i] };
      window.write(LONG, writing.start);
      focus(LONG);
    },
    stop: stopWriting,
    async keep() {
      const mine = writing;
      const { text: given } = window.field(LONG);
      mine.problem = given === mine.start ? "" : await send(mine.option, mine.option.change, given) ?? "";
      if (!mine.problem && writing === mine) stopWriting();
      redraw();
    },
    async line(i) {
      const option = shown[i];
      problems.set(option.name, isNew(option) ? await send(option, option.change, window.field(lineOf(option)).text) : "");
      redraw();
    },
    restore(i) {
      problems.delete(shown[i].name);
      window.write(lineOf(shown[i]), String(shown[i].value ?? ""));
    },
    choose(i) {
      const option = shown[i];
      menu.open(option.title, () => [option.choices.map(({ title, value }) => ({ title, checked: value === option.value, run: () => save(option, option.change, value) }))], { key: `choose ${i}`, align: "end" });
    },
    wait(i) { waiting = shown[i].name; },
    async pressed(keys) {
      const option = shown.find(({ name }) => name === waiting);
      if (keys === "escape") return stopWaiting();
      const problem = await send(option, option.change, keys === "backspace" ? "" : shortcuts.kept(keys));
      if (waiting !== option.name) return;
      if (problem) problems.set(waiting, problem);
      else stopWaiting();
      redraw();
    },
    shades: (...what) => shades.act(...what),
    pick: (i, n) => save(shown[i], shown[i].change, shown[i].choices[n].value),
    shade(i) {
      const { who, value, ...option } = shown[i];
      shades.open({ who, color: value ?? colorOf(app, who), key: "button Another", save: (color) => save(option, option.change, color) });
    },
    look: (i, n) => paint(shown[i], shown[i].choices[n].value),
    part(i, name) {
      const option = shown[i];
      const before = option.value[name];
      shades.open({ color: before, key: `part ${name}`, sees: (color) => tryColors(app, { [name]: color }), leaves: () => tryColors(app), save: (color) => paint(option, { [name]: color }) });
    },
    turn(i) {
      const option = shown[i];
      if (option.run) void Promise.resolve(option.run(!option.value)).then((problem) => {
        problems.set(option.name, problem);
        redraw();
      });
      else if (option.opens) does.section(option.to);
      else if (option.confirm) form.open({ title: option.title, help: option.confirm, label: option.value ? "Turn it off" : "Turn it on", danger: true, save: () => send(option, option.change, !option.value) });
      else void save(option, option.change, !option.value);
    },
    secret: (i) => ask(shown[i]),
    picture: (i) => window.send({ pick: { title: "Change picture", do: ["picture", shown[i].who] } }),
    remove(i) {
      const { title, type, remove } = shown[i];
      if (remove.confirm) ask({ title, type, danger: true, ...remove });
      else void save({ title, type }, remove.change, {});
    },
    copy: (i) => copy(shown[i].copy),
    action: (i) => shown[i].confirm || shown[i].fields?.length ? ask(shown[i]) : save(shown[i], shown[i].change, {}),
  };

  /** One of a list, which opens in its place or goes to the section that has its options. With only an action, that is seen without opening it. */
  function itemNodes(list, { name, title, help, at: seen, to, options }, first) {
    const about = [help, seen && when(seen)].filter(Boolean).join(" · ");
    if (options.length === 1 && options[0].type === "action") return [nodeOf({ ...options[0], title, help: about }, first)];
    const key = `${list}/${name}`;
    const isOpen = opened.has(key);
    return [
      col({ wide: true, ...(!first && { sides: LINE.sides, pt: 1 }) }, row({ key: `item ${key}`, gap: 12, px: 16, h: 50, radius: CORNER.large, wide: true, hover: "hover", role: "button", label: title, ...(to ? { do: ["set", "section", to] } : { expanded: isOpen, do: ["set", "fold", key] }) }, to?.startsWith("@") && avatar(app, to), text(title, { weight: 500, grow: 1, basis: 0, shrink: true, cut: true }), short(about), to ? icon("chevron-right", { size: 15, color: "quiet" }) : arrow(isOpen, { size: 15 }))),
      isOpen && col({ key: `inside ${key}`, wide: true, px: 12, pb: 12 }, col({ wide: true, border: "line", radius: CORNER.medium, fill: "lying", pad: 1 }, options.map((option, i) => nodeOf(option, !i)))),
    ];
  }

  /** Each list in a box of its own, and what is between two of them in another. */
  function groupNodes(section, { title, options }, i) {
    const boxes = [];
    for (const option of options.flatMap((one) => [one.here && here(one.here), one].filter(Boolean))) {
      if (option.type === "list") boxes.push({ isList: true, name: option.title === section.title ? "" : option.title, rows: option.items.flatMap((item, n) => itemNodes(option.name, item, !n)) });
      else if (!boxes.length || boxes.at(-1).isList) boxes.push({ name: boxes.length ? "" : title, rows: [nodeOf(option, true)] });
      else boxes.at(-1).rows.push(nodeOf(option, false));
    }
    return boxes.filter(({ rows }) => rows.length).map(({ name, rows }, n) => col({ wide: true, pt: 28 }, name && text(name, { weight: 600, pb: 8 }), col({ key: `box ${i} ${n}`, wide: true, border: "line", radius: CORNER.large, fill: "lying", pad: 1 }, rows)));
  }

  return {
    isOpen: () => at !== undefined,
    open(name) {
      [at, fromMenu] = [name || "first", false];
      attends = true;
      focus("");
    },
    act(what, ...given) {
      if (waiting && what !== "pressed") stopWaiting();
      return does[what]?.(...given);
    },
    shades,
    isWaiting: () => Boolean(waiting),
    isWriting: () => Boolean(writing) || shades.isOpen() || shown.some(isNew),
    keys: () => waiting ? { any: ["set", "pressed"] } : shades.isOpen() ? shades.keys() : writing || shown.some(isNew) ? {} : { escape: place().above ? ["set", "section", place().above.name] : ["set", "leave"], up: ["set", "step", -1], down: ["set", "step", 1] },
    tree() {
      const { error } = panel.read(at);
      const { listed, section, above, lit } = place();
      if (attends && lit) focus(`section ${lit.name}`);
      attends &&= !lit;
      shown = [];
      return row({ key: "settings", wide: true, tall: true, middle: false, pad: FRAME, gap: FRAME },
        col({ w: 248, tall: true, radius: CORNER.large, fill: "side", shadow: "panel", role: "navigation", label: "Settings" },
          row({ h: 52, pl: LIGHTS - FRAME, pr: 10, gap: 6, wide: true, drag: true }, iconButton("chevron-left", "Back to the conversation", ["set", "leave"], { size: 17 }), text("Settings", { size: 15, weight: 650, track: -0.01 })),
          col({ px: 10, pb: 10, wide: true, scroll: "y", grow: 1, basis: 0 }, listed.map(({ name, title, part, icon: own }, i, all) => [
            part !== all[i - 1]?.part && col({ h: 44, pt: 13.5, px: 8 }, text(part, { weight: 600, color: "quiet" })),
            row({ key: `section ${name}`, h: 32, px: 8, gap: 8, radius: CORNER.medium, wide: true, group: true, hover: name === lit?.name ? "back" : "hover", role: "button", label: title, do: ["set", "section", name, true], ...(name === lit?.name && { fill: "raised", shadow: LOW }) }, row({ w: 20, center: true }, icon(ICONS[name] ?? own ?? "sliders", { size: 15, color: "faint" })), text(title, { weight: name === lit?.name ? 500 : 400, color: name === lit?.name ? "text" : "quiet", lit: "text" })),
          ]))),
        col({ grow: 1, basis: 0, tall: true, radius: CORNER.large, fill: "page", shadow: "panel" }, col({ key: `settings ${section?.name}`, scroll: "y", grow: 1, basis: 0, wide: true, middle: true, px: 20, pt: 44, pb: 44 },
          col({ maxw: WIDTH, wide: true },
            error && text(error, { size: 13, color: "bad", wrap: true, role: "status" }),
            above && row({ gap: 6, pb: 12, x: -8 }, iconButton("chevron-left", `Back to ${above.title}`, ["set", "section", above.name], { size: 17 }), text(above.title, { weight: 700, color: "quiet" })),
            section && [text(section.title, { size: 22, line: 29.7, weight: 600, track: -0.02, role: "heading" }), section.help && text(section.help, { color: "quiet", wrap: true }), section.groups.map((group, i) => groupNodes(section, group, i))]))));
    },
  };
}
