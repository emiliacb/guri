/** The settings, in the place of the conversation: the sections at the left, and the options of the one that is open. */
import { createPanel, isLink, saidApart, when } from "guri/ui";
import { CORNER, LOW, arrow, avatar, button, col, icon, iconButton, linkText, longField, row, text } from "./elements.js";
import { signs } from "./keys.js";
import { LIGHTS } from "./sides.js";
import { WIDTH } from "./views.js";

const ICONS = { machines: "computer", profile: "user", accounts: "link", notifications: "bell", shortcuts: "keyboard", agents: "bot", people: "users", plugins: "plug", advanced: "sliders", encryption: "lock" };
const LINE = { sides: [1, 0, 0, 0], pt: 13, minh: 51 };

const short = (value) => text(value, { color: "quiet", cut: true, maxw: 380 });
const LONG = "long text";
const lineOf = ({ name }) => `line ${name}`;
const small = (label, action, ink) => button(label, action, "", { small: true, ink });

/** By type, what is at the end of the row of an option. `at` finds the option again. */
const CONTROLS = {
  text: ({ value, to }) => [value !== "" && (isLink(String(value)) ? linkText : text)(String(value ?? ""), { color: isLink(String(value)) ? "text" : "quiet", anywhere: true, right: true, maxw: 364 }), to && small("Change", ["set", "section", to])],
  meters: () => [],
  write: ({ title, name, value, kind, min, max }, at, isNew) => kind === "long" ? [small("Edit", ["set", "write", at])] : [
    isNew && button("Save", ["set", "line", at], "primary", { small: true, key: `save ${name}` }),
    row({ w: kind === "number" ? 84 : 180, h: 28, px: 9, radius: CORNER.small, border: "strong", focused: "accent", fill: "raised", ...(kind === "number" && { help: `From ${min} to ${max}` }) }, { t: "field", key: lineOf({ name }), value: String(value ?? ""), label: title, color: "text", wide: true, right: kind === "number", submit: ["set", "line", at], ...(isNew && { keys: { escape: ["set", "restore", at] } }) }),
  ],
  choice: ({ value, choices, other }, at, isNew, isChoosing) => choices.length && choices.every(({ color }) => color) ? [
    row({ gap: 10 }, choices.map((one, i) => row({ key: `dot ${at} ${i}`, w: 20, h: 20, radius: 10, round: true, fill: one.color, role: "radio", label: one.title, help: one.title, checked: one.value === value, do: ["set", "pick", at, i] }, one.value === value && col({ pin: [-4, -4, -4, -4], radius: 14, round: true, border: "text" })))),
    other && small("Another", ["set", "other", at]),
  ] : [row({ key: `choose ${at}`, h: 26, px: 10, gap: 5, radius: CORNER.small, fill: "raised", border: "strong", hover: "hover", shadow: LOW, role: "button", label: "Choose", do: ["set", "choose", at] }, text(choices.find((one) => one.value === value)?.title ?? "none", { size: 13, weight: 500, cut: true, maxw: 220 }), arrow(isChoosing, { size: 13 }))],
  switch: ({ title, value, now }, at) => [now !== undefined && short(value ? "not on yet" : "not off yet"), row({ key: `switch ${at}`, w: 36, h: 22, pad: 3, radius: 11, round: true, fill: "strong", role: "switch", label: title, checked: Boolean(value), do: ["set", "turn", at] }, col({ pin: [0, 0, 0, 0], radius: 11, round: true, fill: "accent", shown: Boolean(value) }), col({ w: 16, h: 16, radius: 8, round: true, x: value ? 14 : 0, fill: "#ffffff", shadow: [1, 2, 0.25, 0.25] }))],
  secret: ({ value, remove }, at) => [remove && small(remove.label, ["set", "remove", at]), small(value ? "Change" : "Connect", ["set", "secret", at])],
  keys: ({ keys }, at) => [small(keys, ["set", "wait", at])],
  action: ({ label, danger, copy }, at) => [copy && small("Copy", ["set", "copy", at]), small(label, ["set", "action", at], danger ? "bad" : "text")],
};

const METER = 148;
const meterNode = ({ title, value, text: said }) => col({ w: METER, gap: 4, role: "meter", label: `${title}: ${said}` },
  text(title, { size: 12, color: "quiet" }), text(said, { size: 12 }),
  row({ w: METER, h: 4, radius: 2, fill: "line" }, col({ w: Math.round(METER * value), h: 4, radius: 2, fill: "accent" })));

const TONES = { good: "good", warn: "warn", bad: "bad", quiet: "quiet" };
const BRANCH = 18; // how far what hangs is from what it hangs from

/** `now` says whether what is written is new, what is wrong with it, and the field of a long text while it is written. */
function optionNode(option, at, first, now, who) {
  const { title, help, note, type, kind, value } = option;
  const { isNew, isChoosing, isWaiting, problem, form } = now;
  return col({ key: `option ${at}`, gap: 20, px: 16, py: 12, minh: 50, middle: !form, wide: true, ...(!first && LINE) }, row({ gap: 20, wide: true }, who && avatar(who.app, title),
    col({ grow: 1, basis: 0, shrink: true }, text(title, { weight: 500, cut: true }), help && text(help, { size: 13, color: "quiet", wrap: true }), kind === "long" && value && !form && text(value, { size: 13, wrap: true, lines: 4, pt: 6 }), note && text(note, { size: 13, color: "warn", wrap: true }), isWaiting && text("Press the new one. Escape leaves it as it was, and Backspace goes back to the usual one", { size: 13, color: "quiet", wrap: true }), problem && text(problem, { size: 13, color: "bad", wrap: true, role: "status" }), type === "meters" && option.meters.length > 0 && row({ gap: 24, pt: 8, wide: true }, option.meters.map(meterNode))),
    !form && row({ gap: 8 }, CONTROLS[type](option, at, isNew, isChoosing).map((node) => node && { ...node, label: node.label && node.t === "row" ? `${node.label}: ${title}` : node.label }))), form);
}

/**
 * @param {{ app: any, window: any, focus: (key: string) => void, form: any, menu: any, shortcuts: any, redraw: () => void }} options `shortcuts` is what navigation.shortcuts has
 */
export function createSettings({ app, window, focus, form, menu, shortcuts, redraw, copy }) {
  const panel = createPanel({ app, redraw });
  const opened = new Set(); // the ones of a list, by name
  let shown = []; // each option that is drawn, by its number
  const starts = new Map(); // what each short field had, by its key
  const problems = new Map(); // what is wrong in each option, by name
  let writing; // the long text that is written, with its option, or nothing
  let waiting; // the name of the shortcut that waits for a combination
  let at; // the section that is open, or nothing if the settings are not

  const sections = () => panel.read().sections;
  const current = () => sections().find(({ name }) => name === at) ?? sections()[0];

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

  const nodeOf = (option, first, who) => {
    if (option.type === "write" && option.kind !== "long") follow(option);
    const isHere = writing?.name === option.name;
    const isWaiting = waiting === option.name;
    const drawn = option.type === "keys" ? { ...option, keys: isWaiting ? "Press the keys…" : signs(shortcuts.textOf(option.value)) } : option;
    const at = shown.push(option) - 1;
    return optionNode(drawn, at, first, { isChoosing: menu.isAt(`choose ${at}`), isWaiting, isNew: isNew(option), problem: problems.get(option.name), form: isHere && longField(LONG, { label: option.title, value: writing.start, line: 21, problem: writing.problem }, ["set", "keep"], ["set", "stop"]) }, who);
  };

  const does = {
    section(name) {
      clean();
      at = name;
    },
    leave() {
      clean();
      at = undefined;
      focus("draft");
    },
    step(by) {
      const all = sections();
      does.section(all[(all.indexOf(current()) + by + all.length) % all.length]?.name);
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
      menu.open(option.title, () => [option.choices.map(({ title, value }) => ({ title, checked: value === option.value, run: () => save(option, option.change, value) })), ...(option.other ? [[{ title: "Another one", run: () => does.other(i) }]] : [])], { key: `choose ${i}`, align: "end" });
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
    pick: (i, n) => save(shown[i], shown[i].change, shown[i].choices[n].value),
    other(i) {
      const { title, other, change, value } = shown[i];
      form.open({ title, label: "Save", fields: [{ name: "other", title: `Write ${other}`, type: "write", value: "" }], save: ({ other: given = "" }) => send({ title }, change, given) });
    },
    turn(i) {
      const option = shown[i];
      if (option.confirm) form.open({ title: option.title, help: option.confirm, label: option.value ? "Turn it off" : "Turn it on", danger: true, save: () => send(option, option.change, !option.value) });
      else save(option, option.change, !option.value);
    },
    secret: (i) => ask(shown[i]),
    remove: (i) => ask({ title: shown[i].title, type: "secret", danger: true, ...shown[i].remove }),
    copy: (i) => copy(shown[i].copy),
    action: (i) => shown[i].confirm || shown[i].fields?.length ? ask(shown[i]) : save(shown[i], shown[i].change, {}),
  };

  /** One of a list. With only an action, that is seen without opening it. */
  function itemNodes(list, { name, title, help, at: seen, options }, first) {
    const about = [help, seen && when(seen)].filter(Boolean).join(" · ");
    const who = title.startsWith("@") && { app };
    if (options.length === 1 && options[0].type === "action") return [nodeOf({ ...options[0], title, help: about }, first, who)];
    const key = `${list}/${name}`;
    const isOpen = opened.has(key);
    return [
      col({ wide: true, ...(!first && { sides: LINE.sides, pt: 1 }) }, row({ key: `item ${key}`, gap: 12, px: 16, h: 50, radius: CORNER.large, wide: true, hover: "hover", role: "button", label: title, expanded: isOpen, do: ["set", "fold", key] }, who && avatar(app, title), text(title, { weight: 500, grow: 1 }), short(about), arrow(isOpen, { size: 15 }))),
      isOpen && col({ key: `inside ${key}`, wide: true, px: 12, pb: 12 }, col({ wide: true, border: "line", radius: CORNER.medium, fill: "back", pad: 1 }, options.map((option, i) => nodeOf(option, !i)))),
    ];
  }

  /** One node of a map, with what hangs from it below, joined by lines. */
  function branchNode(map, { name, title, state, tone, help, options, items = [] }) {
    const key = `${map}/${name}`;
    const isOpen = opened.has(key);
    return col({ key: `node ${key}`, wide: true, gap: 6 },
      col({ wide: true, border: "line", radius: CORNER.large, fill: "raised", pad: 1 },
        row({ key: `item ${key}`, gap: 10, px: 12, minh: 40, radius: CORNER.large, wide: true, hover: "hover", role: "button", label: [title, state, help].filter(Boolean).join(", "), expanded: isOpen, do: ["set", "fold", key] }, text(title, { weight: 500, cut: true, grow: 1, basis: 0, shrink: true }), help && short(help), state && text(state, { size: 12, color: TONES[tone] }), arrow(isOpen, { size: 15 })),
        isOpen && col({ key: `inside ${key}`, wide: true, sides: LINE.sides, pt: 1 }, options.map((option, i) => nodeOf(option, !i)))),
      items.length > 0 && col({ wide: true, gap: 6 }, items.map((one, i) => row({ key: `branch ${map}/${one.name}`, wide: true, middle: false },
        col({ w: BRANCH, tall: true }, col({ pin: [-6, null, i === items.length - 1 ? null : 0, 6], w: 1, fill: "strong", ...(i === items.length - 1 && { h: 27 }) }), col({ pin: [20, 0, null, 6], h: 1, fill: "strong" })),
        col({ grow: 1, basis: 0, shrink: true }, branchNode(map, one))))));
  }

  /** Each list in a box of its own, and what is between two of them in another. */
  function groupNodes(section, { title, options }, i) {
    if (options[0].type === "map") return col({ wide: true, pt: 28 }, options[0].items.map((one) => branchNode(options[0].name, one)));
    const boxes = [];
    for (const option of options) {
      if (option.type === "list") boxes.push({ isList: true, name: option.title === section.title ? "" : option.title, rows: option.items.flatMap((item, n) => itemNodes(option.name, item, !n)) });
      else if (!boxes.length || boxes.at(-1).isList) boxes.push({ name: boxes.length ? "" : title, rows: [nodeOf(option, true)] });
      else boxes.at(-1).rows.push(nodeOf(option, false));
    }
    return boxes.filter(({ rows }) => rows.length).map(({ name, rows }, n) => col({ wide: true, pt: 28 }, name && text(name, { weight: 600, pb: 8 }), col({ key: `box ${i} ${n}`, wide: true, border: "line", radius: CORNER.large, fill: "raised", pad: 1 }, rows)));
  }

  return {
    isOpen: () => at !== undefined,
    open(name) {
      at = name || "first";
      focus("");
    },
    act(what, ...given) {
      if (waiting && what !== "pressed") stopWaiting();
      return does[what]?.(...given);
    },
    isWaiting: () => Boolean(waiting),
    isWriting: () => Boolean(writing) || shown.some(isNew),
    keys: () => waiting ? { any: ["set", "pressed"] } : writing || shown.some(isNew) ? {} : { escape: ["set", "leave"], up: ["set", "step", -1], down: ["set", "step", 1] },
    tree() {
      const { error } = panel.read(at);
      const section = current();
      shown = [];
      return row({ key: "settings", wide: true, tall: true, middle: false },
        col({ w: 248, pr: 1, tall: true, fill: "side", sides: [0, 1, 0, 0], role: "navigation", label: "Settings" },
          row({ h: 52, pl: LIGHTS, pr: 10, gap: 6, wide: true, drag: true }, iconButton("chevron-left", "Back to the conversation", ["set", "leave"], { size: 17 }), text("Settings", { size: 15, weight: 650, track: -0.01 })),
          col({ px: 10, wide: true }, sections().map(({ name, title, part }, i, all) => [
            part !== all[i - 1]?.part && col({ h: 42, pt: 13.5, px: 8 }, text(part, { weight: 600, color: "quiet" })),
            row({ key: `section ${name}`, h: 32, px: 8, gap: 8, radius: CORNER.medium, wide: true, group: true, hover: name === section?.name ? "selected" : "hover", role: "button", label: title, do: ["set", "section", name], ...(name === section?.name && { fill: "selected" }) }, row({ w: 20, center: true }, icon(ICONS[name] ?? "sliders", { size: 15, color: "faint" })), text(title, { weight: name === section?.name ? 500 : 400, color: name === section?.name ? "text" : "quiet", lit: "text" })),
          ]))),
        col({ key: `settings ${section?.name}`, scroll: "y", grow: 1, basis: 0, tall: true, middle: true, pl: 21, pr: 20, pt: 44, pb: 44 },
          col({ maxw: WIDTH, wide: true },
            error && text(error, { size: 13, color: "bad", wrap: true, role: "status" }),
            section && [text(section.title, { size: 22, line: 29.7, weight: 600, track: -0.02, role: "heading" }), section.help && text(section.help, { color: "quiet", wrap: true }), section.groups.map((group, i) => groupNodes(section, group, i))])));
    },
  };
}
