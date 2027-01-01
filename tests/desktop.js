/** The window of guri without the program that draws it: it keeps the trees that the program would get, with a person that clicks and writes. */
import { join } from "node:path";
import { findProgram } from "../plugins/desktop/window.js";
import { goOut } from "../src/out.js";
import { Plugins } from "../src/plugins.js";
import { SOCKET } from "../src/server.js";
import { createWorkspaces } from "../src/workspaces.js";
import "./settled.js";
import { PASSWORD, ROOT, until } from "./setup.js";

/** Whether its program is built and has the editor of Rubric, which there is only for a Mac with Apple silicon. */
export const hasEditor = Boolean(findProgram()) && process.platform === "darwin" && process.arch === "arm64";

/** A keychain in memory. The one of who runs this is never read. */
export function createSecrets() {
  const kept = new Map();
  return {
    kept,
    get: async ({ name }) => kept.get(name) ?? null,
    set: async ({ name, value }) => { kept.set(name, value); },
    delete: async ({ name }) => kept.delete(name),
  };
}

/**
 * @param {any} guri
 * @param {any} [secrets]
 * @param {string[]} [args] opens the program too, without a screen. Then what is written and the keys go through it
 */
export function createDesktop(guri, secrets = createSecrets(), args) {
  const parts = {};
  const sent = [];
  const fields = {}; // what the program has in each one
  const waiting = []; // what the program has to do
  let program;
  let missing; // what a click did not find
  let window;
  let focus;
  let selected; // the field whose text goes away with what is written next

  const nodesOf = (node) => [node, ...(node.t === "part" ? [parts[node.name] ?? {}] : [...(node.in ?? []), ...(node.tail ? [node.tail] : [])]).flatMap(nodesOf)];
  const nodes = () => ["over", "root"].flatMap((name) => nodesOf(parts[name] ?? {}));
  const textOf = ({ t, s, runs, label, before, after }) => t === "head" ? label : t === "changes" ? `${before}\n${after}` : s ?? runs?.map((run) => run.s).join("");
  const shown = () => nodes().map(textOf).filter(Boolean).join("\n");
  const said = (key) => sent.findLast((line) => line[key] !== undefined)?.[key];
  const found = (name) => nodes().find((node) => (node.do || node.off) && (node.key === name || node.label === name));
  const sees = async (text) => {
    await until(() => shown().includes(text), `${text} in:\n${shown()}`);
    await globalThis.settled(); // what has the keys is said after what is shown
  };
  const hear = async (line) => {
    window.hear(line);
    await globalThis.settled();
  };

  /** Asks the program for a key, some letters or a picture. What it says has the `clock` of what moves, in seconds. */
  const ask = async (test) => {
    const said = await new Promise((done) => { program.send({ test: { id: waiting.push(done), ...test } }); });
    const lost = missing;
    missing = undefined;
    if (lost) throw new Error(`the window does not have ${lost}`);
    await globalThis.settled();
    return said;
  };

  function send(line) {
    program?.send(line);
    sent.push(line);
    if (line.part) parts[line.part] = line.tree;
    if (!program && line.focus !== undefined && (line.focus === "note") !== (focus === "note")) void hear({ within: line.focus === "note" });
    if (line.focus || (line.focus === "" && focus === "note")) focus = line.focus;
    if (line.select) selected = line.select;
    if (line.forget) delete fields[line.forget];
    if (line.note) fields.note = { n: 0, text: line.note.text };
    if (line.put) {
      const { text, n } = fields.note;
      fields.note = { n: n + 1, text: text.slice(0, line.put.from) + line.put.text + text.slice(line.put.to) };
      void hear({ typed: "note", ...fields.note, before: line.put.from + line.put.text.length });
    }
    if (line.reopen) {
      fields.note = { n: fields.note.n + 1, text: line.reopen.text };
      void hear({ typed: "note", ...fields.note, before: 0 });
    }
    if (line.set) fields[line.set.field] = { n: 0, ...fields[line.set.field], text: line.set.text };
  }

  const desktop = {
    main: "cmd", // the key of the system that it has without the program
    parts, sent, secrets, nodes, shown, sees, said, hear,
    /** Until no conversation is open. */
    isHome: () => until(() => nodes().some(({ key }) => key === "start"), () => `no conversation is open in:\n${shown()}`),
    state: {},
    /** The one of the workspace in front. */
    get app() { return desktop.state.open?.get(desktop.state.address)?.app; },
    saved: {},
    /** What the computer of the window has: its plugins, and the programs of guri. */
    plugins: new Plugins(guri.dir),
    programs: { find() {} },
    focus: () => focus,
    window: () => window,
    ask,
    /** Until nothing moves in the program. Without a graphics card each frame takes a while, so it draws one each time. */
    isStill: () => until(async () => !(await ask({ pass: 50 })).moves, "it is still", 60_000),
    close: () => program?.close(),
    text: (field = focus) => fields[field]?.text ?? "",
    /** @param {{ url: string, unix?: string }} [where] the gateway */
    async open(where = { unix: join(guri.dir, SOCKET), url: "http://guri" }) {
      const { open } = await desktop.plugins.load("desktop");
      const { createWindow, startWindow } = await import(join(ROOT, "plugins", "desktop", "window.js"));
      const start = () => window = Object.assign(createWindow(send), !args && { main: desktop.main });
      if (args) {
        program = startWindow({ args: ["--headless", ...args] });
        program.hear = (said) => {
          if (said.missing) missing = said.missing;
          else if (said.tested) waiting[said.tested - 1](said);
          else window.hear(said);
        };
      }
      desktop.stop = await open({ ...where, plugins: desktop.plugins, image: () => desktop.image, saveDownload: async (file) => { desktop.downloaded = file; return `~/Downloads/${file.name}`; }, goOut, state: desktop.state, saved: desktop.saved, programs: desktop.programs, save: (changes) => Object.assign(desktop.saved, changes), workspaces: createWorkspaces(guri.dir, secrets, "desktop"), start, build: () => desktop.build?.(), reopen: () => desktop.reopen?.(), leave: (code) => desktop.left?.(code) });
    },
    async login(password = PASSWORD, name = "emilia") {
      desktop.focus() === "name" && await desktop.write(name);
      await desktop.key("enter");
      await desktop.write(password);
      await desktop.key("enter");
    },
    /** Clicks on what has that key or that label. */
    async press(name) {
      const node = await until(() => found(name), `${name} in:\n${shown()}`);
      if (node.off) throw new Error(`${name} is off`);
      if (program && node.key) await ask({ do: "click", key: node.key });
      else await hear({ act: node.do });
    },
    async write(text) {
      if (program) return ask({ do: "write", text });
      if (selected === focus) fields[focus].text = "";
      selected = undefined;
      const { text: before = "", n = 0 } = fields[focus] ?? {};
      fields[focus] = { text: before + text, n: n + 1 };
      await hear({ typed: focus, text: before + text, before: (before + text).length, n: n + 1 });
    },
    /** A key goes to who asked for it, and then to the field. With main it is the main key of the window. */
    async key(name) {
      if (program) return ask({ do: "key", key: name });
      const field = nodes().find((node) => ["field", "note"].includes(node.t) && node.key === focus);
      const { any, ...keys } = said("keys") ?? {};
      const pressed = name.replace("main", window.main);
      const action = any ? [...any, pressed] : keys[pressed] ?? field?.keys?.[name.replace(window.main, "main")] ?? (name === "enter" ? field?.submit : undefined);
      if (action) await hear({ act: action });
      return Boolean(action);
    },
  };
  return desktop;
}
