/** The field where a page is written, which is Rubric: a text goes in, and a text comes out. What it does not do is asked for in its repository, and never done here. */
import { EMBEDS, LINKS, PREVIEWS, copiedCode, cursorIn, inField, parseMarkdown } from "/ui.js";
import { element } from "./element.js";
import { isNew } from "./keep.js";
import { copyNode } from "./markdown.js";
import { combinationOf } from "./shortcuts.js";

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

  /** A button to copy each code, over its first line, which has only the fence. It is beside the lines of Rubric, and not among them. */
  function drawCopies(mine) {
    if (!mine.copies.parentElement) return; // the field was closed
    const lines = [...mine.root.querySelectorAll(":scope > div > div")];
    const written = mine.editor && !mine.marks ? mine.editor.note.text.split("\n") : [];
    const found = [];
    for (let at = 0, end; at < written.length; at = end + 1) {
      for (end = at; lines[end]?.classList.contains("rubric-fence"); end++);
      let first = at;
      for (const block of parseMarkdown(written.slice(at, end).join("\n"))) { // two codes can be one after the other
        if (block.type !== "code") continue;
        const last = Math.min(first + block.text.split("\n").length + 1, end - 1);
        if (copiedCode(block.text).trim()) found.push({ first: lines[first], last: lines[last], code: copiedCode(block.text) });
        first = last + 1;
      }
    }
    while (mine.copies.children.length > found.length) mine.copies.lastChild.remove();
    for (const [i, { first, last, code }] of found.entries()) {
      const node = mine.copies.children[i] ?? mine.copies.appendChild(copyNode(code));
      Object.assign(node, { code, first, last });
      node.style.top = `${first.getBoundingClientRect().top - mine.copies.parentElement.getBoundingClientRect().top}px`;
    }
    near(mine);
  }

  /** Which buttons have the pointer or the cursor in their code. */
  function near(mine) {
    const cursor = document.activeElement === mine.root ? getSelection().anchorNode : null;
    for (const node of mine.copies.children) {
      const top = node.first.getBoundingClientRect().top;
      const isIn = (y) => y >= top && y < node.last.getBoundingClientRect().bottom;
      const at = cursor && (cursor.nodeType === 1 ? cursor : cursor.parentElement);
      node.classList.toggle("near", isIn(mine.pointer) || Boolean(at && (node.first.compareDocumentPosition(at) & 4 || node.first.contains(at)) && (node.last.compareDocumentPosition(at) & 2 || node.last.contains(at))));
    }
  }

  async function make(mine, text) {
    try {
      const { createEditor, core } = await load();
      const editor = await createEditor(mine.root, { core, text, marks: mine.marks, ...on.previews.inPage, onChange: () => { if (now === mine) on.wrote(); }, onLink: on.follow });
      if (now !== mine) return editor.close();
      mine.editor = editor;
      editor.marks = mine.marks;
      for (const plugin of [EMBEDS, PREVIEWS, LINKS]) editor.addPlugin(plugin);
      new MutationObserver(() => drawCopies(mine)).observe(mine.root, { subtree: true, childList: true, characterData: true });
      new ResizeObserver(() => drawCopies(mine)).observe(mine.root);
      drawCopies(mine);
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
    if (!now?.editor) return;
    near(now);
    if (document.activeElement === now.root) on.redraw();
  });

  document.addEventListener("pointermove", ({ clientY, target }) => {
    if (!now) return;
    now.pointer = place.contains(target) ? clientY : undefined;
    near(now);
  });

  return {
    /** Where the field goes when it opens. */
    goesIn(node) {
      if (now && node !== place) node.replaceChildren(now.root, now.copies);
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
      const mine = { root, marks, copies: element("div", "copies") };
      root.addEventListener("compositionstart", () => { mine.composing = true; });
      root.addEventListener("compositionend", () => {
        mine.composing = false;
        on.redraw();
      });
      mine.copies.addEventListener("mousedown", (event) => event.preventDefault()); // the keys stay where the person writes
      root.addEventListener("focus", () => { mine.hadKeys = true; });
      for (const event of ["focus", "blur"]) root.addEventListener(event, on.redraw);
      place.replaceChildren(root, mine.copies);
      now = mine;
      void make(now, text);
    },
    close() {
      now.editor?.close();
      on.previews.leavePage();
      now.root.remove();
      now.copies.remove();
      now = undefined;
    },
    show(marks) {
      now.marks = marks;
      if (!now.editor) return;
      now.editor.marks = marks;
      drawCopies(now);
    },
    /** @param {Map<string, string>} missing what missingIn() says of its links */
    misses(missing) { if (now.editor && isNew(now.root, "missing", [...missing.keys()])) now.editor.missing = missing; },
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
