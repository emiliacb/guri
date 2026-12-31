/**
 * The settings in the terminal, in the place of the conversation: the sections at the left, or first when it is narrow, and the options of the one
 * that is chosen. It draws each option by its type and never knows what it is for. What is being written lives only here, and not in `state`,
 * because it can be a password.
 */
import { DEPTHS, colorOf, createPanel, isPalette, paletteOf, placeIn, shownName, tryColors, when } from "guri/ui";
import { codeOf } from "./colors.js";
import { rowOf, textOf, under } from "./hits.js";
import { areaRows, lineOf, lineRow, moveIn, typeIn } from "./line.js";
import { paint, wrap } from "./markdown.js";
import { cellOf, colorAt, pressShade, shadeRows } from "./shades.js";
import { tint } from "./text.js";

const NARROW = 64; // columns below which there is one thing at a time
const SECTIONS = 20; // columns
const MAX_WIDTH = 84; // of the options, so a value is not far from its title
const AREA = 12; // rows of a long text
const BAR = 10; // columns
const CHOICE = 28; // of the name of some colors, before their picture

const clean = (text) => Bun.stripANSI(String(text ?? "")).replace(/\t/g, "  ").replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, "");
const oneLine = (text) => clean(text).replace(/\s*\n\s*/g, " ");
/** The depths of three colors, from behind to in front, with their accent. Nobody knows what a terminal has behind, so they are the ones of the night, where they are told apart. */
function lookOf(colors) {
  const { dark } = paletteOf(colors);
  return Array.from({ length: DEPTHS }, (_, i) => paint(codeOf(dark[`s${i + 1}`], true) ?? 0, " ")).join("") + tint(dark.wait, "●");
}

/**
 * @param {object} options
 * @param {any} options.app
 * @param {() => void} options.redraw
 * @param {(text: string) => any} options.copy
 * @param {(text: string, width: number) => string} options.fit makes a text exactly that wide
 * @param {any} options.shortcuts what navigation.shortcuts has
 * @param {(written: string) => string} options.readPicture the image of a file, in base64, by its path
 */
export function createSettings({ app, redraw, copy, fit, shortcuts, readPicture }) {
  const { state } = app;
  const panel = createPanel({ app, redraw, terminal: true });
  let dialog; // what is asked for now, over the options: its `type` is choose, form, shade or answer
  let width = 80; // of the options, the last time

  // What there is

  /** Where the person is: the section, the thing of a list that is open inside it, and the rows that can be chosen there. */
  function look() {
    const { settings } = state;
    const { sections: all, error, loading } = panel.read(settings.section);
    const { listed: sections, section, isKnown, above, lit } = placeIn(all, settings.section, settings.fromMenu);
    if (!isKnown && settings.section && all.length) {
      state.notice = `there are no settings called ${settings.section}`;
      Object.assign(settings, { section: undefined, focus: "sections", inside: [] });
    }
    const at = Math.max(0, sections.indexOf(lit));
    let groups = section?.groups ?? [];
    const path = [];
    for (const name of settings.inside) {
      const item = groups.flatMap(({ options }) => options).flatMap(({ name: list, items = [] }) => items.map((one) => ({ ...one, key: `${list}/${one.name}` }))).find(({ key }) => key === name);
      if (!item) break;
      path.push(item);
      groups = [{ options: item.options }];
    }
    if (section) settings.inside.length = path.length; // the rest is gone
    const rows = groups.flatMap(({ title, options }) => [
      ...(title ? [{ title }] : []),
      ...options.flatMap((option) => option.type === "map" ? boxesOf(option) : option.type === "list" ? [...(option.title === section.title ? [] : [{ title: option.title }]), ...option.items.map((item) => ({ key: `${option.name}/${item.name}`, item }))] : [{ key: option.name, option }]),
    ]);
    const keys = rows.flatMap(({ key }) => key ?? []);
    const known = keys.indexOf(settings.key);
    const chosen = known < 0 ? Math.max(0, Math.min(settings.index, keys.length - 1)) : known;
    return { sections, at, section, above, path, rows, keys, chosen, row: rows.find(({ key }) => key && key === keys[chosen]), error, loading };
  }

  const opened = new Set(); // the boxes of the map, by name

  /** The computer of the gateway, and the others hanging from it. An open box has its options under it. */
  function boxesOf({ middle, around }) {
    const rows = (box, first, rest) => [
      { key: `map/${box.name}`, box, first, rest },
      ...(opened.has(box.name) ? box.options.map((option) => ({ key: option.name, option, rest })) : []),
    ];
    return [...rows(middle, " ", " │ "), ...around.flatMap((one, i) => (i === around.length - 1 ? rows(one, " └─ ", "      ") : rows(one, " ├─ ", " │    ")))];
  }

  const choose = (key, index) => Object.assign(state.settings, { key, index });

  // What is asked for

  const ask = (one) => { dialog = { problem: "", ...one }; };

  /** Asks for the password that opens the accounts, in a session that began without it, and goes on with what needed it. */
  const unlock = (help, after) => fill({ title: "Write your password", help }, [{ name: "password", title: "Your password", type: "secret" }], async (given, back) => {
    try {
      await app.call("PUT /sessions/current/password", given);
      after();
    } catch ({ message }) { ask({ ...back, problem: message }); }
    redraw();
  });

  /** Sends a change, and says whether it was done. With an error, what was asked for is `back` to write it again. */
  async function send(option, change, given, back) {
    const leaving = new AbortController();
    const waiting = { type: "answer", waiting: true, text: "…", leaving };
    let mine = dialog = waiting;
    /** It goes on in the browser. */
    function show({ url, give }) {
      if (dialog !== mine) return;
      const done = (address) => {
        if (!address) return;
        give(address);
        mine = dialog = waiting;
      };
      mine = dialog = { type: "form", title: option.title, help: `Choose your account in the page that opened in your browser, and then this goes on by itself. If none opened, go to:\n${url}`, shown: url, label: "If the browser is on another computer, paste here the address where it ended:", line: lineOf(""), problem: "", leaving, done };
      redraw();
    }
    try {
      const { text, copy: shown } = await panel.change(change, given, { show, signal: leaving.signal });
      if (dialog !== mine) return;
      dialog = undefined;
      if (shown) copy(shown);
      if (text && (shown || ["action", "secret", "keys"].includes(option.type))) ask({ type: "answer", text, shown });
      redraw();
      return true;
    } catch ({ message, account }) {
      if (dialog === mine && account?.locked) unlock(message, () => send(option, change, given, back));
      else if (dialog === mine) ask(back ? { ...back, problem: message } : { type: "answer", text: message, failed: true });
    }
    redraw();
  }

  /** Runs it after a yes, if there is something to ask. What takes something away starts in the no. */
  function sure({ title, confirm, folder, label, danger }, run) {
    if (!confirm) return run();
    ask({ type: "choose", title, text: confirm, folder, at: danger ? 1 : 0, choices: [{ title: label, danger, run: () => { if (dialog.isWhole) run(); } }, { title: "Cancel", run: () => { dialog = undefined; } }] });
  }

  /** The question of each button of an option that has two. */
  const takes = (option) => sure({ title: option.title, ...option.remove, danger: true }, () => send(option, option.remove.change, {}));
  function acts(option) {
    const run = (given, back) => sure(option, () => send(option, option.change, given, back));
    if (option.fields?.length) fill(option, option.fields, run);
    else run({});
  }

  /** Asks for the fields, one after the other, and gives what was written by its name, with what to ask again if it is wrong. */
  function fill({ title, help, command }, fields, after) {
    const all = fields.flatMap((field) => field.again ? [field, { ...field, title: `${field.title}, again`, help: "", same: true }] : [field]);
    const form = (i, given, problem = "", text = all[i].value) => ({
      type: "form", title, help, command, label: all[i].title, hint: all[i].help, hidden: all[i].type === "secret", line: lineOf(all[i].type === "secret" ? "" : clean(text)), problem,
      done(written) {
        if (!written && !all[i].optional) return ask(form(i, given, "write it first"));
        if (all[i].same && written !== given[i - 1]) return ask(form(i - 1, given.slice(0, i - 1), "they are not the same"));
        step(i + 1, [...given, written]);
      },
    });
    function step(i, given) {
      const field = all[i];
      if (!field) return after(Object.fromEntries(given.map((value, at) => [all[at].name, value]).filter(([, value]) => value !== "")), all[0].type === "choice" ? undefined : form(0, [], "", given[0]));
      if (field.type !== "choice") return ask(form(i, given));
      ask({ type: "choose", title, text: field.title, now: field.value, at: Math.max(0, field.choices.findIndex(({ value }) => value === field.value)), choices: field.choices.map((one) => ({ ...one, run: () => step(i + 1, [...given, one.value]) })) });
    }
    step(0, []);
  }

  /** One of the ones to choose, or one of the three colors by itself. All of the screen has the ones that the arrows go to, until they are saved or left. */
  function chooseColors(option) {
    const { title, value, choices, own } = option;
    const leaves = () => tryColors(app);
    async function save(given) {
      tryColors(app, given);
      if (!await send(option, option.change, given)) leaves();
    }
    function shade(name, title, cell) {
      function move(next) {
        tryColors(app, { [name]: colorAt(next) });
        shade(name, title, next);
      }
      ask({ type: "shade", title, cell, move, leaves, done: (color) => color === colorAt(cellOf(value[name])) ? leave() : save({ [name]: color }) }); // no cell is exactly the color that it had
    }
    const all = [
      ...choices.map((one) => ({ ...one, end: lookOf(one.value), run: () => save(one.value) })),
      ...own.parts.map(({ name, title: said }) => ({ title: `${own.title}: ${said}`, end: tint(value[name], "●"), run: () => { leaves(); shade(name, said, cellOf(value[name])); } })),
    ];
    const at = choices.findIndex((one) => isPalette(one.value, value));
    ask({ type: "choose", title, now: choices[at]?.value, at: at < 0 ? choices.length : at, choices: all, leaves, sees: (one) => tryColors(app, one.value) });
  }

  /** What Enter does with an option. */
  function use(option) {
    const { type, title, help, value, change, choices, remove } = option;
    const save = (given, back) => send(option, change, given, back);
    if (type === "text" && option.to) clickSection(option.to);
    else if (type === "text") ask({ type: "answer", title, text: value });
    else if (type === "write") {
      const long = option.kind === "long";
      const edit = (line) => ({ type: "form", title, help, long, hint: option.kind === "number" ? `From ${option.min} to ${option.max}` : "", line, done: (text) => save(text, edit({ text, at: text.length })) });
      ask(edit({ ...lineOf(clean(value)), ...(long && { selected: false }) }));
    } else if (type === "palette") chooseColors(option);
    else if (type === "choice" || type === "color") {
      const shade = (cell) => ask({ type: "shade", title, who: option.who && shownName(app, option.who), cell, move: shade, done: (color) => save(color) });
      const other = type === "color" ? [{ title: "Another one", run: () => shade(cellOf(value ?? colorOf(app, option.who))) }] : [];
      ask({ type: "choose", title, text: help, now: value, at: Math.max(0, choices.findIndex((one) => one.value === value)), choices: [...choices.map((one) => ({ ...one, run: () => save(one.value) })), ...other] });
    } else if (type === "keys") {
      const wait = (one) => {
        const asked = { type: "keys", title, help, now: one.value, problem: "", done: (keys) => send(one, one.change, keys, asked) };
        ask(asked);
      };
      if (option.pair) ask({ type: "choose", title, text: "Which one", at: 0, choices: [option, option.pair].map((one) => ({ title: shortcuts.textOf(one.value), run: () => wait(one) })) });
      else wait(option);
    } else if (option.opens) clickSection(option.to);
    else if (type === "switch") sure({ ...option, label: value ? "Turn it off" : "Turn it on", danger: true }, () => save(!value));
    else if (type === "action") {
      if (!remove) return acts(option);
      ask({ type: "choose", title, text: help, at: 0, choices: [{ title: option.label, run: () => acts(option) }, { title: remove.label, danger: true, run: () => takes(option) }] });
    } else if (type === "picture" && change) {
      const write = () => fill({ title }, [{ name: "path", title: "Path of an image", type: "write" }], ({ path }, back) => {
        try { void save(readPicture(path), back); } catch ({ message }) { ask({ ...back, problem: message }); }
      });
      if (!remove) return write();
      ask({ type: "choose", title, at: 0, choices: [{ title: "Change it", run: write }, { title: remove.label, run: () => send(option, remove.change, {}) }] });
    } else if (type === "secret") {
      const write = () => fill(option, option.fields, save);
      if (!remove) return write();
      ask({ type: "choose", title, text: help, at: 0, choices: [{ title: "Change it", run: write }, { title: remove.label, danger: true, run: () => takes(option) }] });
    }
  }

  // The keys

  function leave() {
    if (dialog) {
      dialog.leaving?.abort();
      dialog.leaves?.();
      dialog = undefined;
    } else if (state.settings.inside.length) choose(state.settings.inside.pop(), 0);
    else if (state.settings.focus === "options" && look().above) {
      const { section: { name }, above } = look();
      clickSection(above.name);
      choose(look().rows.find(({ option, item }) => (option ?? item)?.to === name)?.key, 0);
    } else if (state.settings.focus === "options") state.settings.focus = "sections";
    else state.settings = undefined;
  }

  function dialogKey(key, raw) {
    const { type, line, long, choices, at, waiting, command = dialog.shown } = dialog;
    const step = { up: -1, down: 1 }[key];
    if (key === "escape") return leave();
    if (waiting) return;
    if (type === "shade") return pressShade(dialog, key);
    if (type === "keys") return dialog.done(key === "backspace" ? "" : shortcuts.kept(key));
    if (key === "tab") return command && copy(command);
    if (type === "answer") {
      if (key === "enter") leave();
    } else if (type === "choose") {
      if (step) {
        dialog.at = (at + step + choices.length) % choices.length;
        dialog.sees?.(choices[dialog.at]);
      }
      else if (key === "enter") choices[at].run();
      else if (key === "left") leave();
    } else if (key === "enter") dialog.done(line.text);
    else if (step) dialog.line = long ? moveIn(line, step, width - 5) : line;
    else dialog.line = typeIn(line, raw, long);
  }

  function press(key, raw) {
    state.notice = "";
    if (dialog) return dialogKey(key, raw);
    const { sections, at, keys, chosen, row } = look();
    const { settings } = state;
    const step = { up: -1, down: 1 }[key];
    const enters = key === "enter" || key === "right" || key === " ";
    if (key === "escape" || (key === "left" && settings.focus === "options")) leave();
    else if (key === "tab" && row?.option?.copy) copy(row.option.copy);
    else if (settings.focus === "sections") {
      if (step && sections.length) Object.assign(settings, { section: sections[(at + step + sections.length) % sections.length].name, fromMenu: true, key: undefined, index: 0 });
      else if (enters && keys.length) Object.assign(settings, { section: sections[at].name, fromMenu: true, focus: "options" });
    } else if (step && keys.length) {
      const next = (chosen + step + keys.length) % keys.length;
      choose(keys[next], next);
    } else if (enters && row?.item?.to) clickSection(row.item.to);
    else if (enters && row?.item) {
      settings.inside.push(row.key);
      choose(undefined, 0);
    } else if (key === "right" && row?.option?.to) clickSection(row.option.to);
    else if (enters && row?.box) {
      choose(row.key, chosen);
      if (!opened.delete(row.box.name)) opened.add(row.box.name);
    } else if (enters && row && (key !== "right" || row.option.type !== "switch")) {
      choose(row.key, chosen);
      use(row.option);
    }
  }

  // The mouse

  /** A click does what choosing it with the arrows and Enter does, or only what one of its buttons `does`. */
  function clickRow(key, does = () => press("enter")) {
    const { settings } = state;
    const { section, keys } = look();
    Object.assign(settings, { section: section.name, focus: "options" });
    choose(key, keys.indexOf(key));
    does();
  }
  function clickSection(name, fromMenu = false) {
    dialog?.leaves?.();
    dialog = undefined;
    state.notice = "";
    Object.assign(state.settings, { section: name, fromMenu, focus: "options", inside: [], key: undefined, index: 0 });
  }

  // How it looks

  /** What an option has, in a few words. */
  function valueOf({ type, value, now, kind, choices, own, label, danger, to, pair, who, remove }) {
    if (type === "switch") return `${now !== undefined ? paint(33, value ? "◐ not on yet" : "◐ not off yet") : value ? paint(32, "● on") : paint(90, "○ off")}${to ? " ›" : ""}`;
    if (type === "secret") return value ? paint(32, "● set") : paint(90, "○ not set");
    if (type === "picture") return value ? "its own" : "the little animal";
    if (type === "keys") return [value, pair?.value].filter(Boolean).map(shortcuts.textOf).join("  ");
    if (type === "action") return `${paint(danger ? 31 : 36, `[${oneLine(label)}]`)}${remove ? ` ${paint(31, `[${remove.label}]`)}` : ""}`;
    if (type === "choice" || type === "color") {
      const found = choices.find((one) => one.value === value);
      return found ? `${who ? `${tint(value, `${shownName(app, who)}  ●`)} ` : ""}${oneLine(found.title)}` : paint(90, "none");
    }
    if (type === "palette") return own.isChosen ? own.title : choices.find((one) => isPalette(one.value, value)).title;
    if (type === "text" && to) return `${oneLine(value)} ${paint(36, `[${label ?? "Change"}]`)}`.trim();
    return oneLine(value) || (kind === "long" ? paint(90, "nothing yet") : "");
  }

  /** A title with what it has at the end, which gets half of the row or more if it needs it. */
  function headRow(title, value, room, isChosen) {
    const most = Math.max(room - Bun.stringWidth(title) - 2, Math.floor(room / 2));
    const end = Bun.stringWidth(value) > most ? `${fit(value, most).trimEnd()}\x1b[39m` : value;
    const row = `${fit(title, room - Bun.stringWidth(end) - 1)} ${end}`;
    return isChosen ? paint(7, ` ${Bun.stripANSI(row)} `) : ` ${row} `;
  }

  const words = (text, room, color, margin = " ") => text ? wrap(clean(text), room).map((row) => `${margin}${color ? paint(color, row.trim()) : row.trim()}`) : [];

  /** A line that starts with a bullet is one of a list, and goes on below its own text. */
  const linesOf = (text, room) => (text ?? "").split("\n").flatMap((line) => !line.startsWith("• ") ? (line ? words(line, room) : [""])
    : words(line.slice(2), room - 2, undefined, "").map((row, i) => ` ${i ? " " : "•"} ${row}`));

  const bar = (value) => `${"█".repeat(Math.round(value * BAR))}${paint(90, "░".repeat(BAR - Math.round(value * BAR)))}`;

  function boxRows({ box, first, rest }, room, isChosen) {
    const isOpen = opened.has(box.name);
    const load = (parts, margin) => parts.map((part) => `${margin}${fit(part.title, 10)}${bar(part.value)} ${part.text}`);
    const more = (said, margin) => (isOpen && said ? wrap(clean(said), Math.max(10, room - Bun.stringWidth(margin))).map((row) => `${margin}${paint(90, row.trim())}`) : []);
    const lines = [
      `${isChosen ? `${first.slice(0, -1)}${paint(7, ` ${oneLine(box.title)} `)}` : `${first}${paint(1, oneLine(box.title))}`} ${paint(box.off ? 31 : 90, oneLine(box.state))}`,
      ...load(box.load, rest),
      ...box.about.flatMap((said) => more(said, rest)),
      ...box.agents.filter(({ asleep }) => isOpen || !asleep).flatMap((agent) => [`${rest}● ${oneLine(agent.title)}`, ...more(agent.help, `${rest}  `), ...load(agent.load, `${rest}  `)]),
    ];
    return lines.map((line) => Bun.stringWidth(line) > room ? `${fit(line, room)}\x1b[0m` : line);
  }

  function optionRows(row, room, isChosen) {
    const { title, option, item, box } = row;
    if (title) return [` ${paint("1;36", fit(oneLine(title), room))}`];
    if (box) return boxRows(row, room, isChosen);
    if (option) return [headRow(oneLine(option.title), valueOf(option), room, isChosen), ...words(option.help, room - 2, 90, "   "), ...words(option.note, room - 2, 33, "   ")];
    const about = [oneLine(item.help), item.at && when(item.at)].filter(Boolean).join(" · ");
    return [headRow(tint(item.color, oneLine(item.title)), `${paint(90, about)} ›`, room, isChosen)];
  }

  function dialogRows(room, height) {
    const { type, title, text, folder, help, command, label, hint, hidden, line, long, problem, choices, at, now, failed } = dialog;
    const wrong = [...(choices?.[at].help ? ["", ...words(choices[at].help, room, 90)] : []), ...(problem ? ["", ...words(problem, room, 31)] : [])];
    const head = [...(title ? ["", ` ${paint(1, fit(oneLine(title), room))}`] : []), ...words(help, room, 90), ""];
    if (type === "shade") return [...head, ...shadeRows(dialog, room, height - head.length)];
    if (type === "answer") return [...head, ...words(text, room, failed && 31)];
    if (type === "keys") return [...head, ...words(`Press the new combination. Now it is ${shortcuts.textOf(now)}`, room), ...wrong];
    if (type === "choose") {
      const above = [...head, ...linesOf(text, room), ...(text ? [""] : []), ...(folder ? [...words(folder, room, 90), ""] : [])];
      const most = Math.max(1, height - wrong.length - Math.min(choices.length, 4)); // or what is chosen would be out of the screen
      const cut = words("… make the terminal taller to read all of it, and say yes", room, 33);
      dialog.isWhole = above.length <= most; // nobody says yes to what they could not read
      if (!dialog.isWhole) above.splice(Math.max(0, most - cut.length), Infinity, ...cut);
      const size = Math.max(1, height - above.length - wrong.length);
      const first = Math.max(0, Math.min(at - Math.floor(size / 2), choices.length - size));
      const list = choices.slice(first, first + size).map((one, i) => {
        const row = fit(`${now !== undefined && one.value === now ? "✓" : " "} ${oneLine(one.title)}`, one.end ? CHOICE : room);
        const end = one.end ? ` ${one.end}` : "";
        return rowOf({ text: first + i === at ? paint(7, ` ${row} `) + end : ` ${one.danger ? paint(31, row) : tint(one.color, row)} ${end}`, run: one.run });
      });
      return [...above, ...list, ...wrong];
    }
    const dots = (part) => "•".repeat([...part].length);
    const field = hidden ? { text: dots(line.text), at: dots(line.text.slice(0, line.at)).length } : line;
    const above = [...head, ...(command ? [...words("Run this in a terminal of yours, and paste here what it gives you:", room), ...words(command, room, 36), ""] : []), ...words(label, room)];
    const below = [...words(hint, room, 90), ...wrong];
    const box = long ? areaRows(field, room - 2, Math.max(1, Math.min(AREA, height - above.length - below.length))) : [lineRow(field, room - 2)];
    return [...above, ...box.map((row) => ` ${paint(90, "│")} ${row}`), ...below];
  }

  function keysText({ row }) {
    if (dialog?.type === "answer") return dialog.waiting ? "Escape goes back" : `${dialog.shown ? "Tab copies it again · " : ""}Enter goes back`;
    if (dialog?.type === "shade") return "Enter saves · ← → ↑ ↓ move · Escape goes back";
    if (dialog?.type === "choose") return "Enter chooses · ↑ ↓ move · Escape goes back";
    if (dialog?.type === "keys") return "Backspace goes back to the usual one · Escape cancels";
    if (dialog) return `Enter goes on${dialog.long ? " · Ctrl+J a new line" : ""}${dialog.command ? " · Tab copies the command" : dialog.shown ? " · Tab copies the address" : ""} · Escape goes back`;
    if (state.settings.focus === "sections") return "Enter opens · ↑ ↓ move · Escape goes to the conversation";
    if (!row) return "Escape goes back";
    const { type, value, to } = row.option ?? {};
    if (row.box) return `Enter ${opened.has(row.box.name) ? "closes it" : "opens it"} · ↑ ↓ move · Escape goes back`;
    if (type === "picture" && !row.option.change) return "↑ ↓ move · Escape goes back";
    if (to && type !== "switch") return "Enter goes to its setting · ↑ ↓ move · Escape goes back";
    if (row.option?.opens) return "Enter opens its options · ↑ ↓ move · Escape goes back";
    const does = { text: "reads it whole", write: "changes it", choice: "chooses", color: "chooses", palette: "chooses", switch: value ? "turns it off" : "turns it on", secret: "changes it", picture: "changes it", keys: "waits for a new one", action: "does it" }[type] ?? "opens";
    return `Enter ${does}${row.option?.copy ? " · Tab copies the command" : ""}${to ? " · Right opens its options" : ""} · ↑ ↓ move · Escape goes back`;
  }

  /** The sections, under the name that some of them share. With `wide` they are alone on the screen, with what each one is. */
  function sectionRows({ sections, at }, room, height, wide) {
    const rows = [];
    let current = 0;
    for (const [i, { title, help, part }] of sections.entries()) {
      if (part !== sections[i - 1]?.part) rows.push("", ` ${paint(90, fit(oneLine(part), room))} `);
      if (i === at) current = rows.length;
      const row = ` ${fit(oneLine(title), room)} `;
      const run = () => clickSection(sections[i].name, true);
      rows.push(rowOf({ run, text: i !== at ? row : paint(wide || (state.settings.focus === "sections" && !dialog) ? 7 : 1, row) }));
      if (wide) rows.push(...words(help, room - 2, 90, "   "));
    }
    return rows.slice(Math.max(0, Math.min(current - Math.floor(height / 2), rows.length - height)));
  }

  /** The two buttons of a row that end `at` a column, each one with its question. */
  function buttonsOf({ key, option }, at) {
    const from = at - Bun.stringWidth(`[${option.remove.label}]`);
    return [
      { run: () => clickRow(key, () => acts(option)), from: from - 1 - Bun.stringWidth(`[${oneLine(option.label)}]`), to: from - 1 },
      { run: () => clickRow(key, () => takes(option)), from, to: at },
    ];
  }

  /** The options of where the person is, from the first one that lets the chosen one be seen whole. */
  function listRows({ section, path, rows, row, error, loading }, room, height) {
    if (error) return ["", ...words(error, room, 31)];
    if (loading && !section) return ["", paint(90, " …")];
    const all = path.length ? [] : ["", ...words(section?.help, room, 90)];
    let [start, end] = [0, 0];
    for (const [i, one] of rows.entries()) {
      const isChosen = state.settings.focus === "options" && one === row;
      const before = rows[i - 1];
      if (!before?.title && !(one.item && before?.item) && !(one.box && (before?.box || before?.rest)) && !one.rest) all.push("");
      if (isChosen) start = all.length;
      const { type, to, remove } = one.option ?? {};
      const lead = one.option && one.rest ? one.rest : "";
      const gear = type === "switch" && to ? [{ run: () => clickSection(to), from: room - 1, to: room + 2 }] : type === "action" && remove ? buttonsOf(one, room + 1) : [];
      all.push(...optionRows(one, room - Bun.stringWidth(lead), isChosen).map((text, line) => one.key ? under({ text: `${lead}${text}`, hits: line ? [] : gear }, room + 2, { run: () => clickRow(one.key) }) : `${lead}${text}`));
      if (isChosen) end = all.length;
      if (isChosen && end <= height && one === rows.find(({ key }) => key)) start = 0; // with what is said above it
    }
    const first = Math.min(start, Math.max(end - height, state.settings.top ?? 0));
    state.settings.top = Math.max(0, Math.min(first, all.length - height));
    return all.slice(state.settings.top);
  }

  /** What the keys do, where the mouse can press each one. */
  function keysRows(text, room) {
    const rows = [];
    for (const part of text.split(" · ")) {
      const key = part.match(/^(Enter|Escape|Tab|Backspace|Right) /)?.[1].toLowerCase();
      const shown = { text: paint(90, fit(part, Math.min(room, Bun.stringWidth(part)))), ...(key && { run: () => press(key) }) };
      const last = rows.at(-1);
      if (last && Bun.stringWidth(textOf(last)) + Bun.stringWidth(part) + 3 <= room) rows[rows.length - 1] = rowOf(last, paint(90, " · "), shown);
      else rows.push(rowOf(" ", shown));
    }
    return rows;
  }

  /** @returns {import("./hits.js").Row[]} the screen, with exactly that many rows */
  function rows(columns, height, done, link) {
    const seen = look();
    const isNarrow = columns < NARROW;
    const isMenu = isNarrow && state.settings.focus === "sections" && !dialog; // nothing else fits
    width = Math.min(MAX_WIDTH, columns - (isNarrow ? 0 : SECTIONS));
    const room = width - 2;

    const title = ["Settings", ...(isMenu ? [] : [seen.above?.title, seen.section?.title, ...seen.path.map((one) => one.title)])].filter(Boolean).map(oneLine).join(" › ");
    const said = link ? words(link, columns - 2, 90) : state.notice ? words(oneLine(state.notice), columns - 2, 31) : [done ? ` ${paint(32, clean(done))}` : ""];
    const foot = [...said, ...keysRows(keysText(seen), columns - 1)];
    const size = Math.max(1, height - foot.length - 2);
    const side = isNarrow && !isMenu ? [] : sectionRows(seen, isMenu ? columns - 2 : SECTIONS - 3, size, isMenu);
    const body = isMenu && !seen.error ? [] : dialog ? dialogRows(room, size) : listRows(seen, room, size);
    const shown = Array.from({ length: size }, (_, i) => {
      if (isNarrow) return side[i] ?? body[i] ?? "";
      return rowOf(side[i] || " ".repeat(SECTIONS - 1), paint(90, "│"), body[i] ?? "");
    });
    return [` ${paint(1, fit(title, columns - 2))}`, paint(90, "─".repeat(columns)), ...shown, ...foot].slice(0, height);
  }

  return {
    isOpen: () => Boolean(state.settings),
    /** @returns {boolean} false while something is being written there, unless it closes `anyway` */
    close(anyway) {
      if (anyway) {
        dialog?.leaves?.();
        dialog = undefined;
      }
      if (!dialog) state.settings = undefined;
      return !dialog;
    },
    /** A click on nothing closes what is asked for, but not what is written there, or an answer, which is seen only once. */
    outside() { if (dialog && !dialog.line && dialog.type !== "answer") leave(); },
    /** @param {string} [section] the name of one. Without it the person chooses */
    open(section) {
      dialog?.leaves?.();
      dialog = undefined;
      state.settings = { section: section?.toLowerCase() || undefined, focus: section ? "options" : "sections", inside: [], key: undefined, index: 0 };
      redraw();
    },
    press(key, raw) {
      press(key, raw);
      redraw();
    },
    /** Something was pasted. */
    paste(text) {
      if (dialog?.type === "form") dialog.line = typeIn(dialog.line, text, dialog.long);
      redraw();
    },
    /** The wheel and the page keys. */
    move(step) {
      if (!dialog || dialog.type === "choose") press(step < 0 ? "up" : "down");
      redraw();
    },
    rows,
  };
}
