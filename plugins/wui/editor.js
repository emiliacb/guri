/** The box where the person writes: its keys, its history and what is pasted or dropped in it. */
const KEYS = { Backspace: "backspace", ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", Enter: "enter", Tab: "tab", Escape: "escape" };
const CONTROL = ["o", "r", "t", "x"]; // with Ctrl: for what is chosen in a sidebar, the settings, and what is on a page
const HISTORY = 200;

/**
 * @param {any} field what createDraft() gives
 * @param {Record<string, any>} state keeps the draft and the history
 * @param {object} on what to do with each thing: press, control, submit, asking, paste, quit, page, attach, write and redraw
 */
export function createEditor(field, state, on) {
  let at = -1; // in the history, from the last one
  let search = ""; // what was typed before looking in it
  let attaching = Promise.resolve();
  let failed = 0; // images

  state.history ??= [];

  function put(text) {
    field.value = text;
    field.setSelectionRange(text.length, text.length);
    field.resize();
    on.write();
  }

  /** The next one that starts with what was typed, back in time or forward. */
  function look(step) {
    if (at < 0) search = field.value.slice(0, field.selectionStart);
    let next = at + step;
    while (state.history[next] !== undefined && (!state.history[next].startsWith(search) || state.history[next] === field.value)) next += step;
    if (next >= state.history.length || (step < 0 && at < 0)) return;
    at = Math.max(-1, next);
    put(at < 0 ? search : state.history[at]);
  }

  async function submit() {
    const { channel, to, editing } = state;
    const asking = on.asking();
    const before = failed;
    await attaching; // an image that is on its way goes too
    if (failed !== before) return;
    if (state.channel !== channel || state.to !== to || state.editing !== editing || on.asking() !== asking) return; // what is written was for something else
    const text = field.value.trim();
    if (text && text !== state.history[0]) state.history = [text, ...state.history].slice(0, HISTORY);
    at = -1;
    put("");
    on.submit(text);
  }

  function attach(files) {
    attaching = attaching.then(async () => {
      try {
        field.insert(await on.attach(files));
      } catch (error) {
        failed++;
        state.notice = error.message;
      }
      on.redraw();
    });
  }

  /** Takes the images, and the text without what a line of it cannot have. */
  function take(event, { files, types }, text) {
    const images = [...files].filter(({ type }) => type.startsWith("image/"));
    if (!types.length) return;
    event.preventDefault();
    on.paste();
    state.notice = "";
    if (images.length && on.attach) attach(images);
    else field.insert(text.replace(/\r\n?/g, "\n").replace(/\t/g, "  "));
    on.redraw();
  }

  field.addEventListener("keydown", (event) => {
    const { key, shiftKey, altKey, ctrlKey, metaKey, isComposing } = event;
    const name = KEYS[key];
    const cursor = field.selectionStart;

    if (isComposing || event.keyCode === 229 || ["Shift", "Control", "Alt", "Meta"].includes(key)) return;
    if ((key === "Enter" && (shiftKey || altKey || ctrlKey || metaKey)) || (ctrlKey && key === "j")) field.addLine();
    else if (key === "PageUp" || key === "PageDown") on.page(key === "PageUp" ? -1 : 1);
    else if (ctrlKey && key === "d" && !field.value) on.quit();
    else if (ctrlKey && (key === "u" || key === "w")) {
      const kept = key === "u" ? 0 : field.value.slice(0, cursor).search(/\S+\s*$/);
      if (cursor) field.setSelectionRange(Math.max(0, kept), cursor);
      if (cursor) field.insert("");
    } else if (ctrlKey && !metaKey && !altKey && !shiftKey && CONTROL.includes(key.toLowerCase()) && !(key === "x" && cursor !== field.selectionEnd)) { // that one cuts
      if (!on.control(`ctrl+${key.toLowerCase()}`)) return;
    } else if (metaKey || ctrlKey || (name && (shiftKey || altKey))) return; // of the browser
    else if (!on.press(name ?? key)) {
      if (key === "Enter") void submit();
      else if (key === "ArrowUp" || key === "ArrowDown") look(key === "ArrowUp" ? 1 : -1);
      else return;
    }
    event.preventDefault();
  });
  field.addEventListener("input", () => {
    at = -1;
    field.resize();
    on.write();
    on.redraw();
  });
  field.addEventListener("paste", (event) => take(event, event.clipboardData, event.clipboardData.getData("text/plain")));
  addEventListener("dragover", (event) => event.preventDefault());
  addEventListener("drop", (event) => {
    if (field.has(event.target)) event.stopPropagation(); // the editor would write it too
    field.focus();
    take(event, event.dataTransfer, event.dataTransfer.getData("text/plain"));
  }, { capture: true });

  return {
    text: () => field.value,
    submit,
    attach(files) {
      field.focus(); // it is written where the cursor is
      attach(files);
    },
    before: () => field.value.slice(0, field.selectionStart),
    completes: () => field.completes?.(),
    replace(typed, word) {
      field.focus();
      field.setSelectionRange(field.selectionStart - typed.length, field.selectionStart);
      field.insert(/^@.*\S$/.test(word) ? `${word} ` : word);
    },
    swap: field.swap,
    set: put,
    open(text) {
      put(text);
      field.focus();
    },
  };
}
