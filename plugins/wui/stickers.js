/** The stickers of the person: a click sends one, and the first place makes another from an image. */
import { button, element } from "./element.js";
import { formDialog } from "./form.js";
import { icon } from "./icon.js";
import { stickerNode } from "./images.js";
import { keep } from "./keep.js";
import "./sdk.js";

/** @param {{ app: any, send: (text: string) => void, remove: (name: string) => void, close: () => void }} options `remove` asks before it, and `close` gives the keys back to the field */
export function createStickers({ app, send, remove, close }) {
  const { state } = app;
  const files = Object.assign(element("input"), { type: "file", accept: "image/*", hidden: true });
  const empty = element("p", "quiet", "None yet. Make one from an image, or save the ones that others send.");
  const grid = element("div", "stickers");
  const content = element("ui-popover-content", "popup picker", grid, empty);
  const popover = element("ui-popover", "", content);
  let from;

  for (const [name, value] of Object.entries({ align: "start", "initial-focus": "none", "final-focus": "none", "aria-label": "Stickers" })) content.setAttribute(name, value);
  document.body.append(files, popover);

  function open(anchor) {
    from = anchor;
    update(true);
    content.setAttribute("side", state.channel === null ? "bottom" : "top");
    popover.api.open({ anchor });
    if (document.documentElement.dataset.by === "keys") grid.firstElementChild.focus();
  }

  function leave() {
    popover.api.close();
    close();
  }

  function tileOf({ name, sticker }) {
    if (!sticker) return Object.assign(button("new", "tile new", icon("plus", { size: 20 })), { ariaLabel: "New sticker" });
    const tile = Object.assign(button("send", "tile", stickerNode(app, `:${name}:`, sticker, 64)), { title: `:${name}:`, ariaLabel: `Send ${name}` });
    return Object.assign(element("div", "slot", tile, Object.assign(button("remove", "remove", icon("x", { size: 13 })), { ariaLabel: `Remove ${name}` })), { name });
  }

  function update(opening) {
    if (!opening && !popover.api.isOpen()) return;
    const mine = app.me().stickers ?? [];
    empty.hidden = mine.length > 0;
    keep(grid, [{ name: "" }, ...mine], {
      key: ({ name }) => name,
      make: tileOf,
    });
  }

  async function make([file]) {
    files.value = ""; // the same file again is a change too
    if (!file) return;
    const data = new Uint8Array(await file.arrayBuffer()).toBase64();
    await formDialog({ title: "New sticker", help: "Its name sends it too, written between colons.", label: "Save", fields: [{ name: "name", title: "Name", value: file.name.replace(/\.[^.]*$/, "").toLowerCase() }] }, {
      save: ({ name }) => app.call("POST /stickers", { data, name }).then(() => undefined, ({ message }) => message),
    });
    open(from);
  }

  files.addEventListener("change", () => make([...files.files]));
  grid.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    if (!pressed) return;
    leave();
    if (pressed.act === "new") return files.click();
    const { name } = pressed.parentElement;
    if (pressed.act === "remove") remove(name);
    else send(`:${name}:`);
  });
  addEventListener("hashchange", () => popover.api.close());
  popover.addEventListener("openchange", ({ detail }) => { if (!detail.value && detail.reason !== "imperative") close(); });

  return { isOpen: () => popover.api.isOpen(), toggle: (anchor) => popover.api.isOpen() ? leave() : open(anchor), update };
}
