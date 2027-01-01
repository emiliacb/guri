/** The field where a page is written, which is Rubric: a text goes in, and a text comes out. What it does not do is asked for in its repository, and never done here. */
import { EMBEDS, LINKS, PREVIEWS, addressIn, cursorIn, inField } from "/ui.js";
import { element } from "./element.js";
import { isNew } from "./keep.js";
import { combinationOf } from "./shortcuts.js";

const PATIENCE_MS = 4_900; // Rubric waits 5 seconds for an answer, and never asks again
let loaded;

/** Only who writes a page or reads its changes waits for it. The core is inside the script, because the page only lets it come from there. */
export const load = () => loaded ??= import("./rubric.js").then(async ({ core, createChanges, createEditor }) => ({ createChanges, createEditor, core: await WebAssembly.compile(Uint8Array.from(atob(core), (letter) => letter.charCodeAt(0))) })).catch((error) => {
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
      const { inPage } = on.previews;
      const late = new Map(); // by address, the pictures that arrived when Rubric did not wait for them anymore, like the last ones of many
      const request = async (method, path) => {
        const since = performance.now();
        const card = await inPage.request(method, path);
        if (card?.isPicture && performance.now() - since > PATIENCE_MS) {
          late.set(addressIn(path), { src: card.picture, width: card.width, height: card.height });
          if (now === mine && !mine.composing) mine.editor.missing = mine.missing; // it draws again
        }
        return card;
      };
      const picture = (address) => (!mine.marks && late.get(address)) || inPage.picture(address);
      const editor = await createEditor(mine.root, { core, text, marks: mine.marks, ...inPage, request, picture, onChange: () => { if (now === mine) on.wrote(); }, onLink: on.follow });
      if (now !== mine) return editor.close();
      mine.editor = editor;
      editor.marks = mine.marks;
      for (const plugin of [EMBEDS, PREVIEWS, LINKS]) editor.addPlugin(plugin);
      on.redraw();
    } catch ({ message }) { on.fail(`pages can only be read here: ${message}`); }
  }

  /** In a page that is scrolled the cursor goes to the first line that is seen, and not to its start. */
  function placeWhereRead(root, editor) {
    const page = root.closest(".page");
    if (!page?.scrollTop) return;
    const from = page.getBoundingClientRect().top + (parseFloat(getComputedStyle(page).scrollPaddingTop) || 0);
    const at = [...root.querySelectorAll(":scope > div > div")].findIndex((line) => line.getBoundingClientRect().top >= from);
    if (at < 0) return;
    const end = editor.note.byteOf({ line: at, at: editor.note.lines[at].text.length });
    editor.select(end, end);
  }

  /** Until it had the keys there is no cursor, so what is given goes to the end. */
  function placeCursor() {
    if (now.hadKeys) return;
    const { note } = now.editor;
    const end = note.byteOf({ line: note.lines.length - 1, at: note.lines.at(-1).text.length });
    now.hadKeys = true;
    now.editor.select(end, end);
  }

  document.addEventListener("selectionchange", () => {
    if (now?.editor && document.activeElement === now.root) on.redraw();
  });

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
      const mine = { root, marks, missing: new Map() };
      root.addEventListener("compositionstart", () => { mine.composing = true; });
      root.addEventListener("compositionend", () => {
        mine.composing = false;
        on.redraw();
      });
      root.addEventListener("focus", () => { mine.hadKeys = true; });
      for (const event of ["focus", "blur"]) root.addEventListener(event, on.redraw);
      place.replaceChildren(root);
      now = mine;
      void make(now, text);
    },
    close() {
      now.editor?.close();
      on.previews.leavePage();
      now.root.remove();
      now = undefined;
    },
    show(marks) {
      now.marks = marks;
      if (now.editor) now.editor.marks = marks;
    },
    /** @param {Map<string, string>} missing what missingIn() says of its links */
    misses(missing) { if (now.editor && isNew(now.root, "missing", [...missing.keys()])) now.editor.missing = now.missing = missing; },
    completes: () => true,
    start: () => queueMicrotask(() => { // what calls it shows the field right after, and what is hidden takes no keys
      if (!now) return;
      const { hadKeys, root, editor } = now;
      root.focus({ preventScroll: true });
      if (!hadKeys && editor) placeWhereRead(root, editor);
    }),
    isComposing: () => now.composing,
    /** Another text, of which nothing can be undone, with the cursor in the same words. */
    reopen(text) {
      const { editor, root } = now;
      const next = inField(text);
      const lines = next.slice(0, cursorIn(inField(editor.note.text), next, this.before().length)).split("\n");
      editor.open(text);
      const byte = editor.note.byteOf({ line: lines.length - 1, at: lines.at(-1).length });
      (document.activeElement === root ? editor : editor.note).select(byte, byte); // selecting in the field gives it the keys
    },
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
    line: (at) => now.root.querySelectorAll(":scope > div > div")[at],
    /** The line of each heading. */
    headings() {
      const { note } = now.editor;
      const lines = now.root.querySelectorAll(":scope > div > div");
      const isHeading = (style) => note.styles.some((name, bit) => name.startsWith("heading") && style & 1 << bit);
      return note.look(0, note.lines.length, null).flatMap(({ style }, at) => isHeading(style) ? [lines[at]] : []);
    },
  };
}
