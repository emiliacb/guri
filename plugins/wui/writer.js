/** The field where a page is written, which is Rubric: a text goes in, and a text comes out. What it does not do is asked for in its repository, and never done here. */
import { PREVIEWS } from "/ui.js";
import { element } from "./element.js";
import { combinationOf } from "./shortcuts.js";

let loaded;

/** Only who writes a page waits for it. The core is inside the script, because the page only lets it come from there. */
export const load = () => loaded ??= import("./rubric.js").then(async ({ core, createEditor }) => ({ createEditor, core: await WebAssembly.compile(Uint8Array.from(atob(core), (letter) => letter.charCodeAt(0))) })).catch((error) => {
  loaded = undefined; // the next page tries again
  throw error;
});

/** @param {{ previews: any, wrote: () => void, press: (key: string) => boolean, follow: (link: string) => void, fail: (problem: string) => void, redraw: () => void }} on */
export function createWriter(on) {
  let place; // the node of the page that is on the screen
  let now;

  async function make(mine, text) {
    try {
      const { createEditor, core } = await load();
      const editor = await createEditor(mine.root, { core, text, marks: mine.marks, ...on.previews.options, onChange: () => { if (now === mine) on.wrote(); }, onLink: on.follow });
      if (now !== mine) return editor.close();
      mine.editor = editor;
      editor.marks = mine.marks;
      editor.addPlugin(PREVIEWS);
      on.redraw();
    } catch ({ message }) { on.fail(`pages can only be read here: ${message}`); }
  }

  /** Until it had the keys there is no cursor, so what is given goes to the end. */
  function placeCursor() {
    if (now.hadKeys) return;
    const { note } = now.editor;
    const end = note.byteOf({ line: note.lines.length - 1, at: note.lines.at(-1).text.length });
    now.hadKeys = true;
    now.editor.select(end, end);
  }

  document.addEventListener("selectionchange", () => { if (now?.editor && document.activeElement === now.root) on.redraw(); });

  return {
    /** Where the field goes when it opens. */
    goesIn(node) {
      if (now && node !== place) node.replaceChildren(now.root);
      place = node;
    },
    open(text, marks, label) {
      const root = Object.assign(element("div"), { ariaLabel: label });
      root.addEventListener("keydown", (event) => {
        const key = combinationOf(event);
        if (!key || event.isComposing || !on.press(key)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      });
      root.addEventListener("format", (event) => {
        event.preventDefault();
        if (now.editor) this.format(event.detail);
      });
      const mine = { root, marks };
      root.addEventListener("focus", () => { mine.hadKeys = true; });
      for (const event of ["focus", "blur"]) root.addEventListener(event, on.redraw);
      place.replaceChildren(root);
      now = mine;
      make(now, text);
    },
    close() {
      now.editor?.close();
      now.root.remove();
      now = undefined;
    },
    show(marks) {
      now.marks = marks;
      if (now.editor) now.editor.marks = marks;
    },
    start: () => now.root.focus({ preventScroll: true }),
    /** Gives the keys back, with what was selected. */
    focus() {
      if (!now?.editor || document.activeElement === now.root) return;
      placeCursor();
      const { anchor, head } = now.editor.note;
      now.root.focus({ preventScroll: true });
      now.editor.select(anchor, head); // the browser would go to its start
    },
    format(name) {
      if (!now?.editor) return;
      placeCursor();
      now.editor.format(name);
      on.redraw();
    },
    now: () => now?.editor && now.hadKeys ? now.editor.now : [],
    isReady: () => Boolean(now?.editor),
    hasKeys: () => Boolean(now) && document.activeElement === now.root,
    text: () => now.editor.note.text,
    before() {
      const { note } = now.editor;
      const { line, at } = note.placeOf(note.head);
      return [...note.lines.slice(0, line).map((one) => one.text), note.lines[line].text.slice(0, at)].join("\n");
    },
    complete(typed, word) {
      const { note } = now.editor;
      now.editor.replace(note.head - new TextEncoder().encode(typed).length, note.head, word);
    },
    /** The line of each heading. */
    headings() {
      const { note } = now.editor;
      const lines = now.root.querySelectorAll(":scope > div > div");
      const isHeading = (style) => note.styles.some((name, bit) => name.startsWith("heading") && style & 1 << bit);
      return note.look(0, note.lines.length, null).flatMap(({ style }, at) => isHeading(style) ? [lines[at]] : []);
    },
  };
}
