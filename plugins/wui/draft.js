/** The field of the messages, which is Rubric. Until it is there, and if it cannot be, it is the one of the page, and what is written in one goes on in the other. */
import { element } from "./element.js";
import { load } from "./writer.js";

const SHARED = ["value", "placeholder", "readOnly", "selectionStart", "selectionEnd"];
const DOES = ["focus", "setSelectionRange", "setAttribute", "removeAttribute", "dispatchEvent"];

/** Gives the element of an editor what a textarea has, with its places in letters. */
function asField(root, editor) {
  const focus = root.focus.bind(root);
  let readOnly = false;

  function byteOf(letters) {
    const before = editor.written.text.slice(0, letters).split("\n");
    return editor.note.byteOf({ line: before.length - 1, at: before.at(-1).length });
  }

  for (const type of ["beforeinput", "cut", "drop"]) root.addEventListener(type, (event) => {
    if (!readOnly) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true });
  root.addEventListener("keydown", (event) => {
    const { key, metaKey, ctrlKey, shiftKey } = event;
    if (readOnly && ((metaKey || ctrlKey) && /^[zy]$/i.test(key) || shiftKey && key === "Enter")) event.preventDefault(); // the editor writes with these alone
  }, { capture: true });
  root.addEventListener("format", (event) => {
    if (readOnly || editor.written.from === editor.written.to) return; // without a selection the keys are of the page
    event.preventDefault();
    root.format(event.detail);
  });
  Object.defineProperties(root, {
    value: { get: () => editor.written.text, set: (text) => { editor.open(text); } },
    placeholder: { get: () => editor.hint, set: (text) => { editor.hint = text; } },
    readOnly: { get: () => readOnly, set(is) { root.ariaReadOnly = String(readOnly = is); } },
    selectionStart: { get: () => editor.written.from },
    selectionEnd: { get: () => editor.written.to },
  });
  return Object.assign(root, {
    focus(options) {
      const { anchor, head } = editor.note;
      if (document.activeElement === root) return;
      focus(options);
      editor.select(anchor, head); // the browser would go to its start
    },
    setSelectionRange(from, to) {
      editor.settle();
      editor.select(byteOf(from), byteOf(to));
    },
    insert(text) {
      editor.settle();
      const [from, to] = [editor.note.anchor, editor.note.head].sort((a, b) => a - b);
      if (!readOnly) editor.replace(from, to, text);
    },
    addLine() { if (!readOnly) editor.enter(); },
    canFormat: () => !readOnly,
    format(name) { if (!readOnly) editor.format(name); },
    now: () => editor.now,
  });
}

/** @param {HTMLTextAreaElement} area */
export function createDraft(area) {
  const heard = []; // what listens, for the element that comes after
  let pages; // the plugins that know them, and what they need
  let editor;
  let now = Object.assign(area, {
    insert: (text) => document.execCommand(text ? "insertText" : "delete", false, text), // the only way that undo knows about
    addLine: () => area.insert("\n"),
    canFormat: () => false,
  });
  let composing = false;

  const listen = (type, does) => now.addEventListener(type, does, { capture: true }); // before the editor gets it

  async function change() {
    const { createEditor, core } = await load();
    while (composing) await new Promise((done) => area.addEventListener("compositionend", () => setTimeout(done), { once: true }));
    const root = element("div");
    const hasKeys = document.activeElement === area;
    const { value, selectionStart, selectionEnd } = area;
    const made = await createEditor(root, { core, text: value, request: (_, path) => pages.options.request(_, path), drawn: (path) => pages.options.drawn(path), onChange: () => { for (const [type, does] of heard) if (type === "input") does(); }, onEnter: () => !root.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true })) });
    asField(root, made);
    for (const { name, value: text } of area.attributes) if (!["rows", "style"].includes(name)) root.setAttribute(name, text);
    root.placeholder = area.placeholder;
    root.readOnly = area.readOnly;
    root.setSelectionRange(selectionStart, selectionEnd);
    now = root;
    editor = made;
    for (const plugin of pages?.plugins ?? []) editor.addPlugin(plugin);
    for (const [type, does] of heard) listen(type, does);
    area.replaceWith(root);
    if (hasKeys) root.focus({ preventScroll: true });
  }

  area.addEventListener("compositionstart", () => { composing = true; });
  area.addEventListener("compositionend", () => { composing = false; });
  change().catch(({ message }) => console.warn(`the messages are written without their format: ${message}`));

  return Object.defineProperties({
    /** Whether something is in it. */
    has: (node) => now.contains(node),
    addEventListener(type, does) {
      heard.push([type, does]);
      listen(type, does);
    },
    /** Completes the links with these plugins of Rubric and shows what they say, from then on. */
    completeWith(plugins, options) {
      if (pages) return;
      pages = { plugins, options };
      for (const plugin of plugins) editor?.addPlugin(plugin);
    },
    completes: () => Boolean(editor && pages),
    insert: (text) => now.insert(text),
    addLine: () => now.addLine(),
    canFormat: () => now.canFormat(),
    /** Only where it can. */
    format: (name) => now.format(name),
    now: () => now.now(),
    resize() {
      if (now !== area) return; // it is as high as its text
      area.style.height = "auto";
      area.style.height = `${area.scrollHeight}px`;
    },
    ...Object.fromEntries(DOES.map((name) => [name, (...given) => now[name](...given)])),
  }, Object.fromEntries(SHARED.map((name) => [name, { get: () => now[name], set(value) { now[name] = value; } }])));
}
