/** The program that draws. It hears a line of JSON for each thing to show, and says one for each thing that the person does. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { bundled } from "./bundle.js";

const HERE = import.meta.dir;
const TARGET = join(HERE, "..", "..", "dist", "desktop"); // out of the folder of the plugins, which is watched

/**
 * Where cargo left it, or nothing if nobody built it.
 * @param {string} [root] of guri: a copy of this plugin that has not built its own uses the program of there
 */
export const findProgram = (root = join(HERE, "..", "..")) => [TARGET, join(root, "dist", "desktop")].flatMap((target) => ["release", "debug"].map((kind) => join(target, kind, "guri-desktop"))).find((path) => existsSync(path));

export const SPEAKS = 26; // which lines the program and this file say. It goes up in both, here and in main.rs, when an old program would not understand them
const HOW_TO_BUILD = `the desktop is not built. With Rust, build it once: cargo build --release --manifest-path '${join(HERE, "Cargo.toml")}' --target-dir '${TARGET}'`;

/** Builds the program again, which takes what changed. */
export async function buildProgram() {
  const cargo = Bun.which("cargo");
  if (!cargo || await Bun.spawn([cargo, "build", "--release", "--manifest-path", join(HERE, "Cargo.toml"), "--target-dir", TARGET], { stdout: "ignore", stderr: "inherit" }).exited) throw new Error(HOW_TO_BUILD);
}

/**
 * What the window shows and what is written in it.
 * @param {(line: any) => void} send says something to the program
 */
export function createWindow(send) {
  const parts = new Map(); // what each one shows, to send only the ones that changed
  const fields = new Map(); // what is written in each one
  let notes = 0; // how many were opened, because what is said of the one before can come late
  const drawn = new Set(); // the images that were made here and the program has

  /** What a node has in `svg` is sent once, before the first part that shows it. */
  function apart(key, value) {
    if (key !== "svg") return value;
    if (!drawn.has(this.name)) send({ image: this.name, data: Buffer.from(value).toString("base64") });
    drawn.add(this.name);
  }

  const window = {
    /** What the person did. */
    onSay: (_said) => {},
    onEnd: () => {},
    onFail: (error) => { throw error; },
    speaks: SPEAKS, // of the program, which ends if it says another one
    width: Infinity, // until the program says it
    hasRubric: true, // until the program says that there is none for this computer
    main: process.platform === "darwin" ? "cmd" : "ctrl", // of the program too: it is in this computer, or in the Windows of this Linux
    languages: [], // of the system of the person, the first one that they want first
    send,
    /** Gets what the program says. */
    hear(said) {
      if (said.ready && said.speaks !== SPEAKS) {
        console.error(`this is another version of the window: ${HOW_TO_BUILD}`);
        return window.onEnd();
      }
      if (said.rubric === false) window.hasRubric = false;
      if (said.languages) window.languages = said.languages;
      if (said.width !== undefined) window.width = said.width;
      if (said.cursor !== undefined) return void (fields.has(said.cursor) && fields.set(said.cursor, { ...fields.get(said.cursor), before: said.before }));
      if (said.is !== undefined && said.is !== notes) return;
      if (said.typed !== undefined) fields.set(said.typed, { text: said.text, before: said.before, n: said.n });
      window.onSay(said);
    },
    /** @param {string} name @param {any} [tree] what is in it, or nothing to empty it */
    show(name, tree = {}) {
      const text = JSON.stringify(tree, apart);
      if (parts.get(name) === text) return;
      parts.set(name, text);
      send({ part: name, tree: JSON.parse(text) });
    },
    /** What a field has: its text, and how much of it is before the cursor. */
    field: (name) => fields.get(name) ?? { text: "", before: 0, n: 0 },
    /** Writes in a field, unless the person wrote more meanwhile. With a `step` it can be undone alone, it waits for a letter that is half written, and what it is comes back in `late` if it was not written. */
    write(name, text, before = text.length, step) {
      const { n } = window.field(name);
      fields.set(name, { text, before, n });
      send({ set: { field: name, text, before, n, step } });
    },
    /** Puts a text in the field of Rubric, as a new one. `within` is the key of what scrolls around it. */
    openNote(name, text, marks, within) {
      fields.set(name, { text, before: 0, n: 0 });
      send({ note: { text, marks, within, is: ++notes } });
    },
    /** The next time that they are shown they are new ones. */
    forget(...names) {
      for (const name of names) {
        fields.delete(name);
        send({ forget: name });
      }
    },
  };
  return window;
}

/**
 * Opens the program.
 * @param {{ root?: string, program?: string, args?: string[] }} [options]
 */
export function startWindow({ root, program = findProgram(root), args = [] } = {}) {
  const isApp = process.env.GURI_WINDOW; // app.rs: the window is who opened this
  if (!program && !isApp) throw new Error(HOW_TO_BUILD);
  const child = isApp ? { stdin: Bun.stdout.writer(), stdout: Bun.stdin.stream() } : Bun.spawn([args.length ? program : bundled(program), ...args], { stdin: "pipe", stdout: "pipe", stderr: "inherit" });
  let ended = false;
  const window = createWindow((line) => {
    if (ended) return;
    child.stdin.write(`${JSON.stringify(line)}\n`);
    child.stdin.flush();
  });

  async function listen() {
    const decoder = new TextDecoder();
    let pending = "";
    for await (const chunk of child.stdout) {
      const lines = (pending + decoder.decode(chunk, { stream: true })).split("\n");
      pending = lines.pop();
      for (const line of lines) {
        try { window.hear(JSON.parse(line)); } catch (error) { window.onFail(error); } // and what comes next is still heard
      }
    }
    ended = true;
    const code = await child.exited;
    if (code) console.error(`the window ended with ${child.signalCode ?? code}`);
    window.onEnd(code);
  }

  void listen();
  return Object.assign(window, { close: () => child.stdin.end() });
}
